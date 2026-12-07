/**
 * ============================================================================
 * 37_main_bootstrap.js (v78 - Super Map 2000x2000 Full Integration)
 * 主啟動引導與全系統幀循環協調器（Main Bootstrap & Runtime Coordinator）
 * ============================================================================
 * 職責：
 * 1. 依序初始化渲染核心、07 程序化 PBR 材質工廠、光影霧效、物理碰撞、09 地形系統與 10 超級都市建築系統
 * 2. 完整保留靶場（firing_range）與經典殘破街道（warzone_ruined_street_legacy）模式
 * 3. 對接 09 高度圖丘陵／西側地下混凝土隧道網與 10 模組七大都市分區（高架橋、多層樓板、空中連廊、港區）
 * 4. 透過 10 模組空間雜湊（queryCollidersNear / raycast）加速 2000x2000 戰場碰撞與全區隨機刷怪點採樣
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('37_main_bootstrap.js must load after 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    // 與 09_map_terrain_ground.js 及 10_map_buildings.js 完全對齊的 2000x2000 固定座標系常數
    const DEFAULT_WARZONE_MAP_ID = 'warzone_industrial_2000';
    const LEGACY_WARZONE_MAP_ID = 'warzone_ruined_street_legacy';
    const WARZONE_WORLD_SIZE = 2000;
    const WARZONE_HALF_SIZE = WARZONE_WORLD_SIZE * 0.5;
    const WORLD_MIN_Y = -40;
    const WORLD_MAX_Y = 240; // 支援 180m 蒼穹雙子塔與高層停機坪

    // 與 27_enemy_upper_lower_ik.js UPPER_LOWER_IK_CONFIG 及 30_enemy_tactical_ai.js 完全對齊
    const DEFAULT_CRAB_MIN_LATERAL_SPEED = 0.16;
    const DEFAULT_CRAB_EXPLICIT_STRAFE_MIN_LATERAL_SPEED = 0.14;
    const DEFAULT_CRAB_LATERAL_TO_FORWARD_RATIO = 0.35;
    const DEFAULT_WALK_TO_RUN_START_SPEED = 2.25;
    const DEFAULT_WALK_TO_RUN_END_SPEED = 3.15;

    const WEAPON_MODULES = Object.freeze([
        { id: 'M4A1', keys: ['WeaponM4Urgi', 'WeaponM4A1', 'M4A1'] },
        { id: 'AK74M', keys: ['WeaponAk74m', 'WeaponAK74M', 'AK74M'] },
        { id: 'MP5', keys: ['WeaponMp5', 'WeaponMP5', 'MP5'] },
        { id: 'AX50', keys: ['WeaponAx50', 'WeaponAX50', 'AX50'] },
        { id: 'M870', keys: ['WeaponM870', 'M870'] },
        { id: 'X16', keys: ['WeaponX16', 'X16'] }
    ]);

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function normalizeAngleRad(rad) {
        let a = rad;
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
    }

    function resolveUpperLowerIkConfig() {
        const regMod = (typeof TacticalWarfare.getModule === 'function'
            ? TacticalWarfare.getModule('27_enemy_upper_lower_ik')
            : null) || TacticalWarfare.EnemyUpperLowerIkModule || null;

        const ikCfg = (regMod && regMod.UPPER_LOWER_IK_CONFIG) ||
            (TacticalWarfare.EnemyUpperLowerIK && TacticalWarfare.EnemyUpperLowerIK.config) ||
            TacticalWarfare.UPPER_LOWER_IK_CONFIG ||
            null;

        const minLateral = (ikCfg && typeof ikCfg.crabMinLateralSpeed === 'number')
            ? ikCfg.crabMinLateralSpeed
            : DEFAULT_CRAB_MIN_LATERAL_SPEED;
        const explicitMinLateral = (ikCfg && typeof ikCfg.crabExplicitStrafeMinLateralSpeed === 'number')
            ? ikCfg.crabExplicitStrafeMinLateralSpeed
            : DEFAULT_CRAB_EXPLICIT_STRAFE_MIN_LATERAL_SPEED;
        const lateralRatio = (ikCfg && typeof ikCfg.crabLateralToForwardRatio === 'number')
            ? ikCfg.crabLateralToForwardRatio
            : DEFAULT_CRAB_LATERAL_TO_FORWARD_RATIO;

        return {
            minLateral: minLateral,
            explicitMinLateral: explicitMinLateral,
            lateralRatio: lateralRatio,
            walkToRunStart: (ikCfg && typeof ikCfg.walkToRunStartSpeed === 'number')
                ? ikCfg.walkToRunStartSpeed
                : DEFAULT_WALK_TO_RUN_START_SPEED,
            walkToRunEnd: (ikCfg && typeof ikCfg.walkToRunEndSpeed === 'number')
                ? ikCfg.walkToRunEndSpeed
                : DEFAULT_WALK_TO_RUN_END_SPEED
        };
    }

    function ensureVisibleSoldiersBeforeMatchStart() {
        const meshMgr = TacticalWarfare.EnemyMeshManager;
        if (!meshMgr) return;
        const list = typeof meshMgr.getAllSoldiers === 'function' ? meshMgr.getAllSoldiers() : [];
        if (Array.isArray(list) && list.length > 0) return;

        if (typeof meshMgr.spawnSquad === 'function') {
            meshMgr.spawnSquad(3);
        } else if (typeof meshMgr.spawnSoldier === 'function') {
            meshMgr.spawnSoldier({ x: -3.5, y: 0, z: -18 });
            meshMgr.spawnSoldier({ x: 3.5, y: 0, z: -22 });
        }
    }

    function clearAllEnemyEntities() {
        const aiMod = TacticalWarfare.EnemyTacticalAI;
        if (aiMod) {
            if (typeof aiMod.clearAll === 'function') aiMod.clearAll();
            else if (typeof aiMod.clear === 'function') aiMod.clear();
            else if (typeof aiMod.reset === 'function') aiMod.reset();
        }

        const ikMod = TacticalWarfare.EnemyUpperLowerIK;
        if (ikMod) {
            if (typeof ikMod.clearAll === 'function') ikMod.clearAll();
            else if (typeof ikMod.clear === 'function') ikMod.clear();
            else if (typeof ikMod.reset === 'function') ikMod.reset();
        }

        const meshMgr = TacticalWarfare.EnemyMeshManager;
        if (meshMgr) {
            if (typeof meshMgr.clearAll === 'function') meshMgr.clearAll();
            else if (typeof meshMgr.clearAllSoldiers === 'function') meshMgr.clearAllSoldiers();
            else if (typeof meshMgr.clear === 'function') meshMgr.clear();
        }
    }

    class MainBootstrap {
        constructor() {
            this.initialized = false;
            this.running = false;
            this.paused = false;
            this.rafId = null;
            this._lastTimeMs = 0;
            this.scene = null;
            this._unsubscribers = [];
            this._activeWeaponId = 'M4A1';
            this._activeMapId = DEFAULT_WARZONE_MAP_ID;
            this._grenades = [];
            this._grenadeTimer = 0;
            this._grenadeCooldown = 0.65;
            this._handsController = null;
            this._handsContainer = null;
            this._flashbangOverlayEl = null;
            this._flashbangTimer = 0;
            this._flashbangDuration = 0;
            this._flashbangPeakOpacity = 0;
            this._lastLobbyShowcaseSig = '';
            this._warzoneX16AutoSwitched = false;
            this._tick = this._tick.bind(this);
        }

        _getPbrTextureFactory() {
            return TacticalWarfare.PBRTextureFactory ||
                (typeof TacticalWarfare.getModule === 'function'
                    ? TacticalWarfare.getModule('07_pbr_texture_factory')
                    : null) ||
                null;
        }

        _normalizeMapId(rawMapId) {
            if (rawMapId === 'firing_range') return 'firing_range';
            if (rawMapId === LEGACY_WARZONE_MAP_ID || rawMapId === 'warzone_ruined_street') {
                return LEGACY_WARZONE_MAP_ID;
            }
            if (typeof rawMapId === 'string' && rawMapId.length > 0) {
                if (rawMapId === 'warzone_urban_2000' || rawMapId === 'warzone_super_2000') {
                    return DEFAULT_WARZONE_MAP_ID;
                }
                return rawMapId;
            }
            return DEFAULT_WARZONE_MAP_ID;
        }

        _setLobby3dActive(active, syncWeaponId) {
            const lobby3d = TacticalWarfare.UiLobby3d;
            if (!lobby3d) return;

            const weaponId = syncWeaponId || this._getSelectedWeaponId(this._activeWeaponId);
            if (typeof lobby3d.setActive === 'function') {
                lobby3d.setActive(Boolean(active));
            } else if (active && typeof lobby3d.show === 'function') {
                lobby3d.show();
            } else if (!active && typeof lobby3d.hide === 'function') {
                lobby3d.hide();
            }

            if (active) {
                if (typeof lobby3d.setWeapon === 'function') {
                    lobby3d.setWeapon(weaponId);
                } else if (typeof lobby3d.selectWeapon === 'function') {
                    lobby3d.selectWeapon(weaponId);
                }
                this._syncLobbyShowcaseAttachments(true);
            }
        }

        _isFiringRangeMode() {
            const matchFlag = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('match.isFiringRange', false));
            const mapId = GameState && typeof GameState.get === 'function'
                ? this._normalizeMapId(GameState.get('world.mapId', this._activeMapId))
                : this._activeMapId;
            return matchFlag || mapId === 'firing_range';
        }

        _keepRangePlayerSafe() {
            if (!this._isFiringRangeMode()) return;

            const healthMod = TacticalWarfare.PlayerHealthArmor;
            if (healthMod) {
                const maxHp = typeof healthMod.maxHealth === 'number' ? healthMod.maxHealth : 100;
                const curHp = typeof healthMod.health === 'number' ? healthMod.health : maxHp;
                if (curHp < maxHp) {
                    if (typeof healthMod.heal === 'function') {
                        healthMod.heal(maxHp - curHp);
                    } else if (typeof healthMod.setHealth === 'function') {
                        healthMod.setHealth(maxHp);
                    } else {
                        healthMod.health = maxHp;
                    }
                }
            }
        }

        _triggerFlashbangBlindEffect(intensity, duration) {
            const clampedIntensity = clamp(typeof intensity === 'number' ? intensity : 0.85, 0.1, 1.0);
            const dur = clamp(typeof duration === 'number' ? duration : 2.2, 0.5, 4.0);

            if (!this._flashbangOverlayEl && typeof document !== 'undefined' && document.body) {
                const el = document.createElement('div');
                el.id = 'tw-flashbang-blind-overlay';
                el.style.position = 'fixed';
                el.style.inset = '0';
                el.style.pointerEvents = 'none';
                el.style.zIndex = '9998';
                el.style.background = 'radial-gradient(circle, rgba(255,255,255,0.98) 0%, rgba(244,248,255,0.94) 100%)';
                el.style.opacity = '0';
                el.style.transition = 'opacity 0.06s linear';
                document.body.appendChild(el);
                this._flashbangOverlayEl = el;
            }

            this._flashbangPeakOpacity = clampedIntensity;
            this._flashbangDuration = dur;
            this._flashbangTimer = dur;

            if (this._flashbangOverlayEl) {
                this._flashbangOverlayEl.style.opacity = String(clampedIntensity);
            }
        }

        _updateFlashbangBlindEffect(dt) {
            if (this._flashbangTimer <= 0) return;
            this._flashbangTimer = Math.max(0, this._flashbangTimer - dt);
            if (!this._flashbangOverlayEl) return;

            if (this._flashbangTimer <= 0 || this._flashbangDuration <= 0) {
                this._flashbangOverlayEl.style.opacity = '0';
                return;
            }

            const ratio = clamp(this._flashbangTimer / this._flashbangDuration, 0, 1);
            const curve = Math.pow(ratio, 1.45);
            this._flashbangOverlayEl.style.opacity = String((this._flashbangPeakOpacity * curve).toFixed(3));
        }

        _clearFlashbangBlindEffect() {
            this._flashbangTimer = 0;
            this._flashbangDuration = 0;
            this._flashbangPeakOpacity = 0;
            if (this._flashbangOverlayEl) {
                this._flashbangOverlayEl.style.opacity = '0';
            }
        }

        _resolveEntityPos(entity) {
            if (!entity) return null;
            if (entity.position && typeof entity.position.x === 'number') {
                return entity.position;
            }
            if (entity.rootGroup && entity.rootGroup.position && typeof entity.rootGroup.position.x === 'number') {
                return entity.rootGroup.position;
            }
            if (entity.mesh && entity.mesh.position && typeof entity.mesh.position.x === 'number') {
                return entity.mesh.position;
            }
            if (typeof entity.x === 'number' && typeof entity.z === 'number') {
                return entity;
            }
            return null;
        }

        _resolveEntityVel(entity) {
            if (!entity) return null;
            if (entity.velocity && typeof entity.velocity.x === 'number') {
                return entity.velocity;
            }
            if (entity.vel && typeof entity.vel.x === 'number') {
                return entity.vel;
            }
            return null;
        }

        _isEntityInTunnel(x, y, z) {
            const groundMod = TacticalWarfare.MapTerrainGround;
            if (groundMod && typeof groundMod.isInsideTunnel === 'function') {
                return Boolean(groundMod.isInsideTunnel(x, y, z));
            }
            if (this._activeMapId !== DEFAULT_WARZONE_MAP_ID) return false;
            return x >= -975 && x <= -725 && z >= -485 && z <= 485 && typeof y === 'number' && y < -0.8;
        }

        /**
         * 雙層地表（09 丘陵與地下隧道）＋多樓層／高架橋／空中連廊（10 超級地圖）行走高度解析
         */
        _resolveWalkableGroundY(x, currentY, z) {
            const groundMod = TacticalWarfare.MapTerrainGround;
            const bldgMod = TacticalWarfare.MapBuildings;
            let bestY = null;

            if (groundMod) {
                // 09_map_terrain_ground.js: getSurfaceHeightAt(x, currentY, z)
                if (typeof groundMod.getSurfaceHeightAt === 'function') {
                    const gy = groundMod.getSurfaceHeightAt(x, currentY, z);
                    if (typeof gy === 'number' && Number.isFinite(gy)) {
                        bestY = gy;
                    }
                } else if (typeof groundMod.getHeightAt === 'function') {
                    const gy = groundMod.getHeightAt(x, z);
                    if (typeof gy === 'number' && Number.isFinite(gy)) {
                        bestY = gy;
                    }
                }
            }

            if (bldgMod) {
                // 10_map_buildings.js (超級地圖): getWalkableSurfaceHeightAt(x, z, currentY)
                if (typeof bldgMod.getWalkableSurfaceHeightAt === 'function') {
                    const by = bldgMod.getWalkableSurfaceHeightAt(x, z, currentY);
                    if (typeof by === 'number' && Number.isFinite(by)) {
                        const inTunnel = this._isEntityInTunnel(x, currentY, z);
                        if (inTunnel && typeof bestY === 'number' && bestY < -1.0) {
                            // 位於地下混凝土隧道內時，鎖定隧道底板而非地表高架/屋頂
                            if (by <= -0.5) {
                                bestY = Math.max(bestY, by);
                            }
                        } else if (bestY === null || by > bestY) {
                            bestY = by;
                        }
                    }
                } else if (typeof bldgMod.getFloorHeightAt === 'function') {
                    const by = bldgMod.getFloorHeightAt(x, currentY, z);
                    if (typeof by === 'number' && Number.isFinite(by)) {
                        if (bestY === null || by > bestY) {
                            bestY = by;
                        }
                    }
                }
            }

            return bestY;
        }

        _syncEnemyMeshPosition(soldier, pos) {
            if (!soldier || !pos) return;
            const nextY = typeof pos.y === 'number' && !Number.isNaN(pos.y)
                ? pos.y
                : (soldier.position && typeof soldier.position.y === 'number' ? soldier.position.y : 0);

            if (typeof soldier.setTransform === 'function') {
                soldier.setTransform(
                    pos.x,
                    nextY,
                    pos.z,
                    typeof soldier.yaw === 'number' ? soldier.yaw : undefined,
                    typeof soldier.isCrouching === 'boolean' ? soldier.isCrouching : undefined,
                    typeof soldier.isPeeking === 'boolean' ? soldier.isPeeking : undefined,
                    typeof soldier.peekSide === 'number' ? soldier.peekSide : undefined,
                    typeof soldier.nvgDeployed === 'boolean' ? soldier.nvgDeployed : undefined
                );
            } else {
                if (soldier.position) {
                    soldier.position.x = pos.x;
                    soldier.position.y = nextY;
                    soldier.position.z = pos.z;
                }
                if (soldier.rootGroup && soldier.rootGroup.position) {
                    soldier.rootGroup.position.set(pos.x, nextY, pos.z);
                }
                if (soldier.mesh && soldier.mesh.position) {
                    soldier.mesh.position.set(pos.x, nextY, pos.z);
                }
            }
        }

        _writeBackEnemyPositionToSources(soldierId, pos) {
            if (!soldierId || !pos) return;
            const sources = [
                TacticalWarfare.EnemyTacticalAI,
                TacticalWarfare.EnemyLocomotion,
                TacticalWarfare.EnemyUpperLowerIK
            ];

            for (let i = 0; i < sources.length; i += 1) {
                const src = sources[i];
                if (!src) continue;

                let rec = null;
                if (typeof src.getAgent === 'function') {
                    rec = src.getAgent(soldierId);
                } else if (src.states && typeof src.states.get === 'function') {
                    rec = src.states.get(soldierId);
                } else if (src.enemies && typeof src.enemies.get === 'function') {
                    rec = src.enemies.get(soldierId);
                } else if (Array.isArray(src.enemies)) {
                    rec = src.enemies.find((item) => item && item.id === soldierId) || null;
                }

                if (rec) {
                    const recPos = this._resolveEntityPos(rec);
                    if (recPos) {
                        recPos.x = pos.x;
                        if (typeof pos.y === 'number' && !Number.isNaN(pos.y)) {
                            recPos.y = pos.y;
                        }
                        recPos.z = pos.z;
                    }
                }
            }
        }

        /**
         * 收集局部碰撞箱：
         * 1. 優先透過 10_map_buildings.js 的空間雜湊 queryCollidersNear(x, z, radius) 取得周邊建築／掩體 AABB
         * 2. 補充 PhysicsCollision 註冊的動態／道具／地形邊界碰撞體
         */
        _collectCollisionBoxes(phys, centerX, centerZ, queryRadius) {
            const boxes = [];
            const hasCenter = typeof centerX === 'number' && typeof centerZ === 'number' &&
                Number.isFinite(centerX) && Number.isFinite(centerZ);
            const r = typeof queryRadius === 'number' && queryRadius > 0 ? queryRadius : 28.0;

            const pushCollider = (item) => {
                if (!item || item.isTrigger || item.enabled === false) return;
                if (typeof item.minX === 'number' && typeof item.maxX === 'number' &&
                    typeof item.minZ === 'number' && typeof item.maxZ === 'number') {
                    if (hasCenter && (item.maxX < centerX - r || item.minX > centerX + r ||
                        item.maxZ < centerZ - r || item.minZ > centerZ + r)) {
                        return;
                    }
                    boxes.push({
                        minX: item.minX,
                        maxX: item.maxX,
                        minY: typeof item.minY === 'number' ? item.minY : WORLD_MIN_Y,
                        maxY: typeof item.maxY === 'number' ? item.maxY : WORLD_MAX_Y,
                        minZ: item.minZ,
                        maxZ: item.maxZ
                    });
                    return;
                }

                const pos = item.position || item.center || null;
                const size = item.size || item.halfExtents || null;
                if (pos && size && typeof pos.x === 'number' && typeof pos.z === 'number') {
                    const hx = typeof size.x === 'number' ? (size.x > 4 ? size.x * 0.5 : size.x) : 0.6;
                    const hz = typeof size.z === 'number' ? (size.z > 4 ? size.z * 0.5 : size.z) : 0.6;
                    const hy = typeof size.y === 'number' ? size.y : 3.0;
                    const baseY = typeof pos.y === 'number' ? pos.y : 0;
                    if (hasCenter && (pos.x + hx < centerX - r || pos.x - hx > centerX + r ||
                        pos.z + hz < centerZ - r || pos.z - hz > centerZ + r)) {
                        return;
                    }
                    boxes.push({
                        minX: pos.x - hx,
                        maxX: pos.x + hx,
                        minY: baseY,
                        maxY: baseY + hy,
                        minZ: pos.z - hz,
                        maxZ: pos.z + hz
                    });
                } else if (pos && typeof pos.x === 'number' && typeof pos.z === 'number') {
                    const rad = typeof item.radius === 'number' ? item.radius : (typeof item.halfExtent === 'number' ? item.halfExtent : 0.55);
                    const h = typeof item.height === 'number' ? item.height : 2.5;
                    const baseY = typeof pos.y === 'number' ? pos.y : 0;
                    if (hasCenter && (pos.x + rad < centerX - r || pos.x - rad > centerX + r ||
                        pos.z + rad < centerZ - r || pos.z - rad > centerZ + r)) {
                        return;
                    }
                    boxes.push({
                        minX: pos.x - rad,
                        maxX: pos.x + rad,
                        minY: baseY,
                        maxY: baseY + h,
                        minZ: pos.z - rad,
                        maxZ: pos.z + rad
                    });
                }
            };

            // 1. 10_map_buildings.js 空間網格快速近鄰查詢
            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod && typeof bldgMod.queryCollidersNear === 'function' && hasCenter) {
                const nearList = bldgMod.queryCollidersNear(centerX, centerZ, r);
                if (Array.isArray(nearList)) {
                    for (let i = 0; i < nearList.length; i += 1) {
                        pushCollider(nearList[i]);
                    }
                }
            }

            // 2. PhysicsCollision 補充動態障礙物 / 靶場 / Props
            if (phys) {
                const rawLists = [];
                if (typeof phys.queryNear === 'function' && hasCenter) {
                    const q = phys.queryNear(centerX, centerZ, r);
                    if (Array.isArray(q)) rawLists.push(q);
                } else if (typeof phys.getColliders === 'function') {
                    const c = phys.getColliders();
                    if (Array.isArray(c)) rawLists.push(c);
                } else if (Array.isArray(phys.colliders)) {
                    rawLists.push(phys.colliders);
                } else if (Array.isArray(phys.boxes)) {
                    rawLists.push(phys.boxes);
                } else if (phys.colliders && typeof phys.colliders.forEach === 'function') {
                    const temp = [];
                    phys.colliders.forEach((v) => temp.push(v));
                    rawLists.push(temp);
                }

                for (let li = 0; li < rawLists.length; li += 1) {
                    const list = rawLists[li];
                    for (let i = 0; i < list.length; i += 1) {
                        pushCollider(list[i]);
                    }
                }
            }

            return boxes;
        }

        _pushCircleOutOfAabb(pos, vel, radius, height, boxes) {
            if (!pos || !Array.isArray(boxes) || boxes.length === 0) return false;
            let moved = false;
            const feetY = typeof pos.y === 'number' ? pos.y : 0;
            const headY = feetY + height;
            // 允許 0.42m 階梯／門檻自動攀升（對齊 10 模組 0.2m 階梯與人行道緣石）
            const stepTolerance = 0.42;

            for (let pass = 0; pass < 2; pass += 1) {
                for (let i = 0; i < boxes.length; i += 1) {
                    const b = boxes[i];
                    if (headY <= b.minY + 0.05 || feetY >= b.maxY - stepTolerance) continue;

                    const closestX = clamp(pos.x, b.minX, b.maxX);
                    const closestZ = clamp(pos.z, b.minZ, b.maxZ);
                    const dx = pos.x - closestX;
                    const dz = pos.z - closestZ;
                    const distSq = dx * dx + dz * dz;

                    if (distSq >= radius * radius) continue;

                    if (distSq > 1e-8) {
                        const dist = Math.sqrt(distSq);
                        const overlap = radius - dist + 0.005;
                        const nx = dx / dist;
                        const nz = dz / dist;
                        pos.x += nx * overlap;
                        pos.z += nz * overlap;
                        moved = true;

                        if (vel) {
                            const vn = vel.x * nx + vel.z * nz;
                            if (vn < 0) {
                                vel.x -= nx * vn;
                                vel.z -= nz * vn;
                            }
                        }
                    } else {
                        const dLeft = Math.abs(pos.x - b.minX);
                        const dRight = Math.abs(b.maxX - pos.x);
                        const dFront = Math.abs(pos.z - b.minZ);
                        const dBack = Math.abs(b.maxZ - pos.z);
                        const minEdge = Math.min(dLeft, dRight, dFront, dBack);

                        if (minEdge === dLeft) {
                            pos.x = b.minX - radius - 0.005;
                            if (vel && vel.x > 0) vel.x = 0;
                        } else if (minEdge === dRight) {
                            pos.x = b.maxX + radius + 0.005;
                            if (vel && vel.x < 0) vel.x = 0;
                        } else if (minEdge === dFront) {
                            pos.z = b.minZ - radius - 0.005;
                            if (vel && vel.z > 0) vel.z = 0;
                        } else {
                            pos.z = b.maxZ + radius + 0.005;
                            if (vel && vel.z < 0) vel.z = 0;
                        }
                        moved = true;
                    }
                }
            }
            return moved;
        }

        _resolveObstacleCollisionForPos(phys, pos, vel, radius, height, boxes) {
            if (!pos) return false;
            const r = typeof radius === 'number' && radius > 0 ? radius : 0.42;
            const h = typeof height === 'number' && height > 0 ? height : 1.78;
            let resolved = false;

            const groundMod = TacticalWarfare.MapTerrainGround;
            const bounds = groundMod && typeof groundMod.getPlayBounds === 'function'
                ? groundMod.getPlayBounds()
                : null;
            if (bounds && typeof bounds.minX === 'number' && typeof bounds.maxX === 'number' &&
                typeof bounds.minZ === 'number' && typeof bounds.maxZ === 'number') {
                const clampedX = clamp(pos.x, bounds.minX + r, bounds.maxX - r);
                const clampedZ = clamp(pos.z, bounds.minZ + r, bounds.maxZ - r);
                if (clampedX !== pos.x || clampedZ !== pos.z) {
                    pos.x = clampedX;
                    pos.z = clampedZ;
                    resolved = true;
                }
            }

            if (phys) {
                if (typeof phys.resolveCapsuleCollision === 'function') {
                    const res = phys.resolveCapsuleCollision(pos, r, h, vel);
                    if (res && typeof res.x === 'number' && typeof res.z === 'number') {
                        pos.x = res.x;
                        pos.z = res.z;
                        resolved = true;
                    } else if (res === true) {
                        resolved = true;
                    }
                } else if (typeof phys.resolveWorldCollision === 'function') {
                    const res = phys.resolveWorldCollision(pos, r, h, vel);
                    if (res && typeof res.x === 'number' && typeof res.z === 'number') {
                        pos.x = res.x;
                        pos.z = res.z;
                        resolved = true;
                    } else if (res === true) {
                        resolved = true;
                    }
                } else if (typeof phys.pushOutOfObstacles === 'function') {
                    phys.pushOutOfObstacles(pos, r, h);
                    resolved = true;
                }
            }

            const localBoxes = Array.isArray(boxes)
                ? boxes
                : this._collectCollisionBoxes(phys, pos.x, pos.z, Math.max(12.0, r * 12));

            if (this._pushCircleOutOfAabb(pos, vel, r, h, localBoxes)) {
                resolved = true;
            }

            const curY = typeof pos.y === 'number' && !Number.isNaN(pos.y) ? pos.y : 0;
            const groundY = this._resolveWalkableGroundY(pos.x, curY, pos.z);
            if (typeof groundY === 'number' && Number.isFinite(groundY)) {
                if (Math.abs(groundY - curY) <= 4.5 || curY < groundY) {
                    pos.y = groundY;
                }
            }

            return resolved;
        }

        /**
         * 解析 2000x2000 戰區玩家安全出生點（對接 10_map_buildings.js getPlayerSpawnPoint）
         */
        _resolveWarzonePlayerSpawn() {
            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod && typeof bldgMod.getPlayerSpawnPoint === 'function') {
                const pt = bldgMod.getPlayerSpawnPoint();
                if (pt && typeof pt.x === 'number' && typeof pt.z === 'number') {
                    const resolvedY = this._resolveWalkableGroundY(pt.x, typeof pt.y === 'number' ? pt.y : 0, pt.z);
                    return {
                        x: pt.x,
                        y: typeof resolvedY === 'number' ? resolvedY : (typeof pt.y === 'number' ? pt.y : 0),
                        z: pt.z,
                        yaw: typeof pt.yaw === 'number' ? pt.yaw : 0
                    };
                }
            }
            return { x: 0, y: 0, z: 32, yaw: 0 };
        }

        /**
         * 2000x2000 七大都市分區＋西側地下隧道隨機刷怪採樣與 AABB 防卡牆驗證
         */
        _sampleRandomWarzoneSpawns(count, playerPos) {
            const targetCount = Math.max(1, count || 1);
            const groundMod = TacticalWarfare.MapTerrainGround;
            const bldgMod = TacticalWarfare.MapBuildings;
            const phys = TacticalWarfare.PhysicsCollision;
            const pX = playerPos && typeof playerPos.x === 'number' ? playerPos.x : 0;
            const pZ = playerPos && typeof playerPos.z === 'number' ? playerPos.z : 0;
            const pY = playerPos && typeof playerPos.y === 'number' ? playerPos.y : 0;

            const candidatePool = [];

            // 1. 優先收集 10_map_buildings.js 七大都市分區候選刷怪點
            if (bldgMod && typeof bldgMod.getEnemySpawnCandidates === 'function') {
                const urbanList = bldgMod.getEnemySpawnCandidates();
                if (Array.isArray(urbanList)) {
                    for (let i = 0; i < urbanList.length; i += 1) {
                        const rawPt = urbanList[i];
                        if (!rawPt || typeof rawPt.x !== 'number' || typeof rawPt.z !== 'number') continue;
                        const hintY = typeof rawPt.y === 'number' ? rawPt.y : 0;
                        const resolvedY = this._resolveWalkableGroundY(rawPt.x, hintY, rawPt.z);
                        candidatePool.push({
                            x: rawPt.x,
                            y: typeof resolvedY === 'number' ? resolvedY : hintY,
                            z: rawPt.z,
                            sector: rawPt.district || rawPt.sector || 'urban_2000'
                        });
                    }
                }
            }

            // 2. 收集 09_map_terrain_ground.js 地形與西側地下隧道候選點
            const terrainMods = [groundMod, bldgMod];
            for (let mi = 0; mi < terrainMods.length; mi += 1) {
                const mod = terrainMods[mi];
                if (!mod) continue;

                if (typeof mod.getRandomSpawnPoints === 'function') {
                    const rnd = mod.getRandomSpawnPoints(targetCount * 4, { x: pX, y: pY, z: pZ });
                    if (Array.isArray(rnd)) {
                        for (let i = 0; i < rnd.length; i += 1) {
                            const pt = rnd[i];
                            if (pt && typeof pt.x === 'number' && typeof pt.z === 'number') {
                                candidatePool.push({
                                    x: pt.x,
                                    y: typeof pt.y === 'number' ? pt.y : 0,
                                    z: pt.z,
                                    sector: pt.sector || 'terrain_anchor'
                                });
                            }
                        }
                    }
                }

                if (typeof mod.getSpawnPoints === 'function') {
                    const list = mod.getSpawnPoints();
                    if (Array.isArray(list)) {
                        for (let i = 0; i < list.length; i += 1) {
                            const rawPt = list[i];
                            if (!rawPt || typeof rawPt.x !== 'number' || typeof rawPt.z !== 'number') continue;
                            const hintY = typeof rawPt.y === 'number' ? rawPt.y : 0;
                            const resolvedY = this._resolveWalkableGroundY(rawPt.x, hintY, rawPt.z);
                            candidatePool.push({
                                x: rawPt.x,
                                y: typeof resolvedY === 'number' ? resolvedY : hintY,
                                z: rawPt.z,
                                sector: rawPt.sector || 'terrain_anchor'
                            });
                        }
                    }
                }
            }

            // Fisher-Yates 洗牌以確保全圖七大都市分區與隧道均勻隨機採樣
            for (let i = candidatePool.length - 1; i > 0; i -= 1) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = candidatePool[i];
                candidatePool[i] = candidatePool[j];
                candidatePool[j] = tmp;
            }

            const chosen = [];
            for (let i = 0; i < candidatePool.length && chosen.length < targetCount; i += 1) {
                const pt = candidatePool[i];
                const dxP = pt.x - pX;
                const dzP = pt.z - pZ;
                const distP = Math.sqrt(dxP * dxP + dzP * dzP);
                const isTunnelAnchor = pt.sector === 'west_underground_tunnel' || pt.y < -1.0;

                // 避開玩家正臉 24m 貼臉刷怪，並優先控制交戰距離在 320m 內（隧道例外）
                if (distP < 24.0) continue;
                if (!isTunnelAnchor && distP > 360.0 && candidatePool.length > targetCount * 2) continue;

                let tooClose = false;
                for (let j = 0; j < chosen.length; j += 1) {
                    const dx = pt.x - chosen[j].x;
                    const dz = pt.z - chosen[j].z;
                    const dy = Math.abs(pt.y - chosen[j].y);
                    if (dy < 2.5 && dx * dx + dz * dz < 16.0) {
                        tooClose = true;
                        break;
                    }
                }
                if (tooClose) continue;

                const testPos = { x: pt.x, y: pt.y, z: pt.z };
                const localBoxes = this._collectCollisionBoxes(phys, testPos.x, testPos.z, 14.0);
                this._resolveObstacleCollisionForPos(phys, testPos, null, 0.45, 1.8, localBoxes);
                chosen.push(testPos);
            }

            // 安全保底採樣（沿周邊街道環帶取點並驗證）
            let attempts = 0;
            while (chosen.length < targetCount && attempts < targetCount * 40) {
                attempts += 1;
                const angle = Math.random() * Math.PI * 2;
                const radius = 38.0 + Math.random() * 140.0;
                const rx = clamp(pX + Math.cos(angle) * radius, -WARZONE_HALF_SIZE + 24, WARZONE_HALF_SIZE - 24);
                const rz = clamp(pZ + Math.sin(angle) * radius, -WARZONE_HALF_SIZE + 24, WARZONE_HALF_SIZE - 24);
                const ry = this._resolveWalkableGroundY(rx, pY, rz);
                const testPos = {
                    x: rx,
                    y: typeof ry === 'number' ? ry : 0,
                    z: rz
                };
                const localBoxes = this._collectCollisionBoxes(phys, testPos.x, testPos.z, 14.0);
                this._resolveObstacleCollisionForPos(phys, testPos, null, 0.45, 1.8, localBoxes);
                chosen.push(testPos);
            }

            return chosen;
        }

        _resolveCharacterEntityCollisions(moveRes) {
            const phys = TacticalWarfare.PhysicsCollision;
            const playerMove = TacticalWarfare.PlayerMovement;
            const meshMgr = TacticalWarfare.EnemyMeshManager;
            const soldiers = (meshMgr && typeof meshMgr.getAllSoldiers === 'function')
                ? meshMgr.getAllSoldiers()
                : [];

            const playerPos = playerMove ? this._resolveEntityPos(playerMove) : null;
            const playerVel = playerMove ? this._resolveEntityVel(playerMove) : null;
            const playerRadius = (playerMove && typeof playerMove.radius === 'number')
                ? Math.max(playerMove.radius, 0.42)
                : 0.45;
            const playerHeight = (playerMove && typeof playerMove.height === 'number')
                ? playerMove.height
                : 1.78;
            const enemyRadius = 0.42;
            const enemyHeight = 1.78;
            const minSep = playerRadius + enemyRadius;
            const minSepSq = minSep * minSep;

            if (playerPos) {
                const playerBoxes = this._collectCollisionBoxes(phys, playerPos.x, playerPos.z, 18.0);
                if (this._resolveObstacleCollisionForPos(phys, playerPos, playerVel, playerRadius, playerHeight, playerBoxes)) {
                    if (moveRes && moveRes.position) {
                        moveRes.position.x = playerPos.x;
                        moveRes.position.y = playerPos.y;
                        moveRes.position.z = playerPos.z;
                    }
                }
            }

            if (!Array.isArray(soldiers) || soldiers.length === 0) return;

            for (let i = 0; i < soldiers.length; i += 1) {
                const sA = soldiers[i];
                if (!sA || sA.isDead || sA.health <= 0) continue;
                const posA = this._resolveEntityPos(sA);
                if (!posA) continue;

                const velA = this._resolveEntityVel(sA);
                const rA = typeof sA.radius === 'number' ? Math.max(sA.radius, enemyRadius) : enemyRadius;
                const prevAX = posA.x;
                const prevAZ = posA.z;
                const prevAY = typeof posA.y === 'number' ? posA.y : 0;

                const boxesA = this._collectCollisionBoxes(phys, posA.x, posA.z, 14.0);
                this._resolveObstacleCollisionForPos(phys, posA, velA, rA, enemyHeight, boxesA);

                if (playerPos) {
                    const dx = posA.x - playerPos.x;
                    const dz = posA.z - playerPos.z;
                    const dy = Math.abs((typeof posA.y === 'number' ? posA.y : 0) - (typeof playerPos.y === 'number' ? playerPos.y : 0));
                    const distSq = dx * dx + dz * dz;
                    if (dy < 1.8 && distSq < minSepSq) {
                        const dist = distSq > 1e-6 ? Math.sqrt(distSq) : 0.001;
                        const nx = distSq > 1e-6 ? (dx / dist) : 1;
                        const nz = distSq > 1e-6 ? (dz / dist) : 0;
                        const overlap = minSep - dist + 0.01;
                        posA.x += nx * overlap;
                        posA.z += nz * overlap;
                        this._resolveObstacleCollisionForPos(phys, posA, velA, rA, enemyHeight, boxesA);
                    }
                }

                for (let j = i + 1; j < soldiers.length; j += 1) {
                    const sB = soldiers[j];
                    if (!sB || sB.isDead || sB.health <= 0) continue;
                    const posB = this._resolveEntityPos(sB);
                    if (!posB) continue;

                    const velB = this._resolveEntityVel(sB);
                    const rB = typeof sB.radius === 'number' ? Math.max(sB.radius, enemyRadius) : enemyRadius;
                    const pairSep = rA + rB;
                    const prevBX = posB.x;
                    const prevBZ = posB.z;
                    const prevBY = typeof posB.y === 'number' ? posB.y : 0;

                    const dx = posB.x - posA.x;
                    const dz = posB.z - posA.z;
                    const dy = Math.abs((typeof posB.y === 'number' ? posB.y : 0) - (typeof posA.y === 'number' ? posA.y : 0));
                    const distSq = dx * dx + dz * dz;
                    if (dy < 1.8 && distSq < pairSep * pairSep) {
                        const dist = distSq > 1e-6 ? Math.sqrt(distSq) : 0.001;
                        const nx = distSq > 1e-6 ? (dx / dist) : ((j % 2 === 0) ? 1 : -1);
                        const nz = distSq > 1e-6 ? (dz / dist) : 0;
                        const pushHalf = (pairSep - dist + 0.01) * 0.5;
                        posA.x -= nx * pushHalf;
                        posA.z -= nz * pushHalf;
                        posB.x += nx * pushHalf;
                        posB.z += nz * pushHalf;

                        const boxesB = this._collectCollisionBoxes(phys, posB.x, posB.z, 14.0);
                        this._resolveObstacleCollisionForPos(phys, posB, velB, rB, enemyHeight, boxesB);
                        const curBY = typeof posB.y === 'number' ? posB.y : 0;
                        if (Math.abs(posB.x - prevBX) > 1e-5 || Math.abs(posB.z - prevBZ) > 1e-5 || Math.abs(curBY - prevBY) > 1e-5) {
                            this._syncEnemyMeshPosition(sB, posB);
                            this._writeBackEnemyPositionToSources(sB.id, posB);
                        }
                    }
                }

                const curAY = typeof posA.y === 'number' ? posA.y : 0;
                if (Math.abs(posA.x - prevAX) > 1e-5 || Math.abs(posA.z - prevAZ) > 1e-5 || Math.abs(curAY - prevAY) > 1e-5) {
                    this._syncEnemyMeshPosition(sA, posA);
                    this._writeBackEnemyPositionToSources(sA.id, posA);
                }
            }
        }

        /**
         * 建築＋地形綜合射線檢測（對接 10_map_buildings.js raycast 與 09 雙層地形）
         */
        _raycastWorldObstacle(origin, direction, maxDistance) {
            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod && typeof bldgMod.raycast === 'function') {
                const hit = bldgMod.raycast(origin, direction, maxDistance);
                if (hit && typeof hit.distance === 'number' && hit.distance <= maxDistance) {
                    return hit;
                }
            }
            return null;
        }

        _amplifyThighPushBack(soldiers) {
            if (!Array.isArray(soldiers) || soldiers.length === 0) return;
        }

        _syncEnemyMatricesAfterIk(soldiers) {
            if (!Array.isArray(soldiers) || soldiers.length === 0) return;
            for (let i = 0; i < soldiers.length; i += 1) {
                const s = soldiers[i];
                if (!s) continue;
                if (s.rootGroup && typeof s.rootGroup.updateMatrixWorld === 'function') {
                    s.rootGroup.updateMatrixWorld(true);
                }
                if (s.mesh && typeof s.mesh.updateMatrixWorld === 'function') {
                    s.mesh.updateMatrixWorld(true);
                }
            }
        }

        _updateEnemySimulation(dt, playerCtx, moveRes) {
            const aiMod = TacticalWarfare.EnemyTacticalAI;
            const locoMod = TacticalWarfare.EnemyLocomotion;
            const meshMgr = TacticalWarfare.EnemyMeshManager;
            const aiHandlesLocomotion = Boolean(aiMod && aiMod.handlesLocomotion === true);

            if (aiMod && typeof aiMod.update === 'function') {
                aiMod.update(dt, playerCtx);
            }

            if (locoMod && typeof locoMod.update === 'function' && !aiHandlesLocomotion) {
                const snapList = (meshMgr && typeof meshMgr.getAllSoldiers === 'function')
                    ? meshMgr.getAllSoldiers().map((s) => {
                        const ag = aiMod && typeof aiMod.getAgent === 'function' ? aiMod.getAgent(s.id) : null;
                        const aiSt = aiMod && typeof aiMod.getEnemyState === 'function' ? aiMod.getEnemyState(s.id) : null;
                        return {
                            id: s.id,
                            isDead: Boolean(s.isDead || s.health <= 0),
                            health: s.health,
                            maxHealth: s.maxHealth,
                            role: s.role,
                            position: s.position
                                ? { x: s.position.x, y: s.position.y, z: s.position.z }
                                : { x: 0, y: 0, z: 0 },
                            velocity: s.velocity
                                ? { x: s.velocity.x, y: s.velocity.y || 0, z: s.velocity.z }
                                : { x: 0, y: 0, z: 0 },
                            desiredVelocity: (ag && ag.desiredVelocity)
                                ? { x: ag.desiredVelocity.x, y: ag.desiredVelocity.y || 0, z: ag.desiredVelocity.z }
                                : ((aiSt && aiSt.desiredVelocity)
                                    ? { x: aiSt.desiredVelocity.x, y: aiSt.desiredVelocity.y || 0, z: aiSt.desiredVelocity.z }
                                    : (s.desiredVelocity
                                        ? { x: s.desiredVelocity.x, y: s.desiredVelocity.y || 0, z: s.desiredVelocity.z }
                                        : { x: 0, y: 0, z: 0 })),
                            targetPosition: (ag && ag.targetPosition)
                                ? { x: ag.targetPosition.x, y: ag.targetPosition.y || 0, z: ag.targetPosition.z }
                                : ((aiSt && aiSt.targetPosition)
                                    ? { x: aiSt.targetPosition.x, y: aiSt.targetPosition.y || 0, z: aiSt.targetPosition.z }
                                    : (s.targetPosition
                                        ? { x: s.targetPosition.x, y: s.targetPosition.y || 0, z: s.targetPosition.z }
                                        : null)),
                            aimTarget: (ag && ag.aimTarget)
                                ? { x: ag.aimTarget.x, y: ag.aimTarget.y, z: ag.aimTarget.z }
                                : ((aiSt && aiSt.aimTarget)
                                    ? { x: aiSt.aimTarget.x, y: aiSt.aimTarget.y, z: aiSt.aimTarget.z }
                                    : (s.aimTarget ? { x: s.aimTarget.x, y: s.aimTarget.y, z: s.aimTarget.z } : null)),
                            speed: typeof s.moveSpeed === 'number' ? s.moveSpeed : 0,
                            forwardSpeed: typeof s.forwardSpeed === 'number' ? s.forwardSpeed : undefined,
                            rightSpeed: typeof s.rightSpeed === 'number' ? s.rightSpeed : 0,
                            isMoving: typeof s.isMoving === 'boolean' ? s.isMoving : undefined,
                            isSprinting: typeof s.isSprinting === 'boolean' ? s.isSprinting : undefined,
                            isRunning: typeof s.isRunning === 'boolean' ? s.isRunning : undefined,
                            isWalking: typeof s.isWalking === 'boolean' ? s.isWalking : undefined,
                            isCrouching: typeof s.isCrouching === 'boolean' ? s.isCrouching : undefined,
                            isSliding: typeof s.isSliding === 'boolean' ? s.isSliding : undefined,
                            isPeeking: typeof s.isPeeking === 'boolean' ? s.isPeeking : undefined,
                            peekSide: typeof s.peekSide === 'number' ? s.peekSide : undefined,
                            isReloading: typeof s.isReloading === 'boolean' ? s.isReloading : undefined,
                            yaw: s && typeof s.yaw === 'number' ? s.yaw : 0
                        };
                    })
                    : [];

                const results = locoMod.update(dt, snapList, playerCtx);
                if (Array.isArray(results) && meshMgr && typeof meshMgr.getSoldier === 'function') {
                    for (let i = 0; i < results.length; i += 1) {
                        const r = results[i];
                        if (!r || !r.id) continue;
                        const s = meshMgr.getSoldier(r.id);
                        if (!s || s.isDead || s.health <= 0) continue;

                        if (r.position) {
                            const groundY = this._resolveWalkableGroundY(r.position.x, r.position.y, r.position.z);
                            const nextY = typeof groundY === 'number' && Number.isFinite(groundY)
                                ? groundY
                                : (typeof r.position.y === 'number' ? r.position.y : (s.position ? s.position.y : 0));

                            if (typeof s.setTransform === 'function') {
                                s.setTransform(
                                    r.position.x,
                                    nextY,
                                    r.position.z,
                                    typeof r.yaw === 'number' ? r.yaw : s.yaw,
                                    typeof r.isCrouching === 'boolean' ? r.isCrouching : s.isCrouching,
                                    typeof r.isPeeking === 'boolean' ? r.isPeeking : s.isPeeking,
                                    typeof r.peekSide === 'number' ? r.peekSide : s.peekSide,
                                    typeof r.nvgDeployed === 'boolean' ? r.nvgDeployed : s.nvgDeployed
                                );
                            } else if (s.position) {
                                s.position.x = r.position.x;
                                s.position.y = nextY;
                                s.position.z = r.position.z;
                                if (typeof r.yaw === 'number') s.yaw = r.yaw;
                            }
                        }

                        if (typeof r.speed === 'number') s.moveSpeed = r.speed;
                        if (typeof r.forwardSpeed === 'number') s.forwardSpeed = r.forwardSpeed;
                        if (typeof r.rightSpeed === 'number') s.rightSpeed = r.rightSpeed;
                        if (typeof r.isMoving === 'boolean') s.isMoving = r.isMoving;
                        if (typeof r.isSprinting === 'boolean') s.isSprinting = r.isSprinting;
                        if (typeof r.isRunning === 'boolean') s.isRunning = r.isRunning;
                        if (typeof r.isWalking === 'boolean') s.isWalking = r.isWalking;
                        if (typeof r.isCrouching === 'boolean') s.isCrouching = r.isCrouching;
                        if (typeof r.isSliding === 'boolean') s.isSliding = r.isSliding;
                        if (typeof r.isPeeking === 'boolean') s.isPeeking = r.isPeeking;
                        if (typeof r.peekSide === 'number') s.peekSide = r.peekSide;
                        if (typeof r.isReloading === 'boolean') s.isReloading = r.isReloading;

                        const curVx = s.velocity && typeof s.velocity.x === 'number' ? s.velocity.x : 0;
                        const curVz = s.velocity && typeof s.velocity.z === 'number' ? s.velocity.z : 0;
                        const curHorizSpeed = Math.sqrt(curVx * curVx + curVz * curVz);
                        if (r.velocity && typeof r.velocity.x === 'number' && typeof r.velocity.z === 'number') {
                            const newHorizSpeed = Math.sqrt(r.velocity.x * r.velocity.x + r.velocity.z * r.velocity.z);
                            if (newHorizSpeed > 0.02 || curHorizSpeed <= 0.02) {
                                if (s.velocity) {
                                    s.velocity.x = r.velocity.x;
                                    s.velocity.y = r.velocity.y || 0;
                                    s.velocity.z = r.velocity.z;
                                } else {
                                    s.velocity = { x: r.velocity.x, y: r.velocity.y || 0, z: r.velocity.z };
                                }
                            }
                        }
                    }
                }
            }

            this._resolveCharacterEntityCollisions(moveRes);
            this._updateEnemyUpperLowerIK(dt, playerCtx);

            if (meshMgr && typeof meshMgr.update === 'function') {
                meshMgr.update(dt, playerCtx);
            }
        }

        _updateEnemyUpperLowerIK(dt, playerCtx) {
            const ikMod = TacticalWarfare.EnemyUpperLowerIK;
            if (!ikMod || typeof ikMod.update !== 'function') return;

            const meshMgr = TacticalWarfare.EnemyMeshManager;
            const soldiers = (meshMgr && typeof meshMgr.getAllSoldiers === 'function')
                ? meshMgr.getAllSoldiers()
                : [];
            if (!Array.isArray(soldiers) || soldiers.length === 0) return;

            const ikCfg = resolveUpperLowerIkConfig();
            const aiMod = TacticalWarfare.EnemyTacticalAI;
            const locoMod = TacticalWarfare.EnemyLocomotion;
            const payloads = [];

            for (let i = 0; i < soldiers.length; i += 1) {
                const s = soldiers[i];
                if (!s) continue;

                let aiAgent = null;
                let aiState = null;
                if (aiMod) {
                    if (typeof aiMod.getAgent === 'function') aiAgent = aiMod.getAgent(s.id);
                    if (typeof aiMod.getEnemyState === 'function') aiState = aiMod.getEnemyState(s.id);
                    else if (aiMod.states && typeof aiMod.states.get === 'function') aiState = aiMod.states.get(s.id);
                    else if (aiMod.enemies && typeof aiMod.enemies.get === 'function') aiState = aiMod.enemies.get(s.id);
                }

                let locoState = null;
                if (locoMod) {
                    if (typeof locoMod.getAgent === 'function') locoState = locoMod.getAgent(s.id);
                    else if (typeof locoMod.getEnemyState === 'function') locoState = locoMod.getEnemyState(s.id);
                    else if (locoMod.states && typeof locoMod.states.get === 'function') locoState = locoMod.states.get(s.id);
                    else if (locoMod.enemies && typeof locoMod.enemies.get === 'function') locoState = locoMod.enemies.get(s.id);
                }

                const rawVel = (aiState && aiState.velocity && (Math.abs(aiState.velocity.x) > 0.01 || Math.abs(aiState.velocity.z) > 0.01))
                    ? aiState.velocity
                    : ((locoState && locoState.velocity && (Math.abs(locoState.velocity.x) > 0.01 || Math.abs(locoState.velocity.z) > 0.01))
                        ? locoState.velocity
                        : ((s.velocity && (Math.abs(s.velocity.x) > 0.01 || Math.abs(s.velocity.z) > 0.01))
                            ? s.velocity
                            : ((aiAgent && aiAgent.desiredVelocity) ? aiAgent.desiredVelocity : s.velocity)));

                let moveSpeed = typeof s.moveSpeed === 'number' && !Number.isNaN(s.moveSpeed) ? s.moveSpeed : 0;
                if (rawVel && typeof rawVel.x === 'number' && typeof rawVel.z === 'number') {
                    const velHoriz = Math.sqrt(rawVel.x * rawVel.x + rawVel.z * rawVel.z);
                    if (velHoriz > moveSpeed) moveSpeed = velHoriz;
                }
                if (aiState && typeof aiState.moveSpeed === 'number' && aiState.moveSpeed > moveSpeed) {
                    moveSpeed = aiState.moveSpeed;
                }
                if (locoState && typeof locoState.speed === 'number' && locoState.speed > moveSpeed) {
                    moveSpeed = locoState.speed;
                }

                const isDead = Boolean(s.isDead || s.health <= 0);
                const isSprinting = Boolean(
                    s.isSprinting ||
                    (aiState && aiState.isSprinting) ||
                    (locoState && locoState.isSprinting) ||
                    moveSpeed >= ikCfg.walkToRunEnd
                );
                const isRunning = Boolean(
                    s.isRunning ||
                    (aiState && aiState.isRunning) ||
                    (locoState && locoState.isRunning) ||
                    isSprinting ||
                    moveSpeed >= ikCfg.walkToRunStart
                );
                const isCrouching = Boolean(
                    s.isCrouching ||
                    (aiState && aiState.isCrouching) ||
                    (locoState && locoState.isCrouching)
                );
                const isSliding = Boolean(
                    s.isSliding ||
                    (aiState && aiState.isSliding) ||
                    (locoState && locoState.isSliding)
                );
                const isPeeking = Boolean(
                    s.isPeeking ||
                    (aiState && aiState.isPeeking) ||
                    (locoState && locoState.isPeeking)
                );
                const isReloading = Boolean(
                    s.isReloading ||
                    (aiState && aiState.isReloading) ||
                    (locoState && locoState.isReloading)
                );

                const aimTarget = (aiAgent && aiAgent.aimTarget) ||
                    (aiState && aiState.aimTarget) ||
                    s.aimTarget ||
                    (playerCtx && playerCtx.position) ||
                    null;

                const yaw = (s.rootGroup && s.rootGroup.rotation && typeof s.rootGroup.rotation.y === 'number' && !Number.isNaN(s.rootGroup.rotation.y))
                    ? s.rootGroup.rotation.y
                    : (typeof s.yaw === 'number' ? s.yaw : 0);

                const ikState = (ikMod && ikMod._states && typeof ikMod._states.get === 'function')
                    ? ikMod._states.get(s.id)
                    : null;
                const fallbackStrafeDir = (ikState && typeof ikState.crabDir === 'number' && ikState.crabDir !== 0)
                    ? ikState.crabDir
                    : 1;

                const strafeDirSign = (aiState && typeof aiState.strafeDir === 'number' && aiState.strafeDir !== 0)
                    ? Math.sign(aiState.strafeDir)
                    : (typeof s.rightSpeed === 'number' && Math.abs(s.rightSpeed) > 0.05
                        ? Math.sign(s.rightSpeed)
                        : (aiState && typeof aiState.rightSpeed === 'number' && Math.abs(aiState.rightSpeed) > 0.05
                            ? Math.sign(aiState.rightSpeed)
                            : fallbackStrafeDir));

                const hasExplicitStrafeIntent = Boolean(
                    (aiState && typeof aiState.strafeDir === 'number' && Math.abs(aiState.strafeDir) > 0.05) ||
                    (aiState && typeof aiState.tacticalState === 'string' &&
                        (aiState.tacticalState === 'engage' || aiState.tacticalState === 'suppress' || aiState.tacticalState === 'flank')) ||
                    (aiState && (aiState.isStrafing || aiState.crabStrafe)) ||
                    (typeof s.rightSpeed === 'number' && Math.abs(s.rightSpeed) > 0.05)
                );

                const forwardX = Math.sin(yaw);
                const forwardZ = Math.cos(yaw);
                const rightX = Math.cos(yaw);
                const rightZ = -Math.sin(yaw);

                const vx = rawVel && typeof rawVel.x === 'number' ? rawVel.x : 0;
                const vz = rawVel && typeof rawVel.z === 'number' ? rawVel.z : 0;
                let signedForward = vx * forwardX + vz * forwardZ;
                let signedRight = vx * rightX + vz * rightZ;

                if (Math.abs(signedRight) < 0.02) {
                    if (typeof s.rightSpeed === 'number' && Math.abs(s.rightSpeed) > 0.02) {
                        signedRight = s.rightSpeed;
                    } else if (aiState && typeof aiState.rightSpeed === 'number' && Math.abs(aiState.rightSpeed) > 0.02) {
                        signedRight = aiState.rightSpeed;
                    }
                }
                if (Math.abs(signedForward) < 0.02 && typeof s.forwardSpeed === 'number') {
                    signedForward = s.forwardSpeed;
                }

                const minLatReq = hasExplicitStrafeIntent
                    ? ikCfg.explicitMinLateral
                    : Math.max(ikCfg.minLateral, Math.abs(signedForward) * ikCfg.lateralRatio);

                const isAimingAtTarget = Boolean(
                    aimTarget &&
                    !isSprinting &&
                    !isSliding &&
                    !isDead &&
                    (
                        (aiState && (
                            aiState.hasTarget === true ||
                            aiState.hasLineOfSight === true ||
                            aiState.isAiming === true ||
                            aiState.isFiring === true
                        )) ||
                        hasExplicitStrafeIntent ||
                        s.isFiring === true ||
                        s.isAiming === true
                    )
                );

                const hasLateralMovement = Math.abs(signedRight) >= minLatReq;
                const isCrabStrafing = Boolean(
                    !isDead &&
                    !isSprinting &&
                    !isSliding &&
                    isAimingAtTarget &&
                    (hasExplicitStrafeIntent || hasLateralMovement) &&
                    (moveSpeed > 0.12 || Math.abs(signedRight) > 0.05 || hasExplicitStrafeIntent)
                );

                if (isCrabStrafing && Math.abs(signedRight) < minLatReq) {
                    signedRight = strafeDirSign * minLatReq;
                }

                const isMoving = Boolean(!isDead && (moveSpeed > 0.08 || isCrabStrafing));
                const isWalking = Boolean(isMoving && !isRunning && !isSprinting && !isSliding);

                payloads.push({
                    id: s.id,
                    soldier: s,
                    mesh: s.mesh || s.rootGroup || null,
                    rootGroup: s.rootGroup || s.mesh || null,
                    bones: s.bones || null,
                    position: s.position,
                    velocity: { x: vx, y: (rawVel && rawVel.y) || 0, z: vz },
                    yaw: yaw,
                    moveSpeed: moveSpeed,
                    forwardSpeed: signedForward,
                    rightSpeed: signedRight,
                    strafeDir: strafeDirSign,
                    isMoving: isMoving,
                    isWalking: isWalking,
                    isRunning: isRunning,
                    isSprinting: isSprinting,
                    isCrouching: isCrouching,
                    isSliding: isSliding,
                    isPeeking: isPeeking,
                    peekSide: typeof s.peekSide === 'number'
                        ? s.peekSide
                        : ((aiState && typeof aiState.peekSide === 'number') ? aiState.peekSide : 1),
                    isReloading: isReloading,
                    isFiring: Boolean(s.isFiring || (aiState && aiState.isFiring)),
                    isAiming: isAimingAtTarget,
                    isCrabStrafing: isCrabStrafing,
                    aimTarget: aimTarget,
                    recoilKick: typeof s.recoilKick === 'number' ? s.recoilKick : 0,
                    hitFlinch: typeof s.hitFlinch === 'number' ? s.hitFlinch : 0,
                    suppressionLevel: (aiState && typeof aiState.suppressionLevel === 'number')
                        ? aiState.suppressionLevel
                        : ((aiAgent && typeof aiAgent.suppressionLevel === 'number') ? aiAgent.suppressionLevel : 0),
                    isDead: isDead
                });
            }

            ikMod.update(dt, payloads, playerCtx);
            this._amplifyThighPushBack(soldiers);
            this._syncEnemyMatricesAfterIk(soldiers);
        }

        _syncMapForCurrentState(force) {
            const rawMapId = GameState && typeof GameState.get === 'function'
                ? GameState.get('world.mapId', this._activeMapId)
                : this._activeMapId;
            const targetMapId = this._normalizeMapId(rawMapId);

            if (!force && this._activeMapId === targetMapId) {
                return targetMapId;
            }

            this._activeMapId = targetMapId;

            if (GameState && typeof GameState.set === 'function') {
                GameState.set('world.mapId', targetMapId);
                GameState.set('match.isFiringRange', targetMapId === 'firing_range');
            }

            // 1. 優先切換 09 地形與地下隧道查詢系統
            if (TacticalWarfare.MapTerrainGround && typeof TacticalWarfare.MapTerrainGround.setMap === 'function') {
                TacticalWarfare.MapTerrainGround.setMap(targetMapId, {
                    pbrFactory: this._getPbrTextureFactory()
                });
            }

            // 2. 接著切換 10 超級地圖建築系統（依賴 09 地形高度與隧道座標）
            if (TacticalWarfare.MapBuildings && typeof TacticalWarfare.MapBuildings.setMap === 'function') {
                TacticalWarfare.MapBuildings.setMap(targetMapId, {
                    terrain: TacticalWarfare.MapTerrainGround || null,
                    physics: TacticalWarfare.PhysicsCollision || null,
                    pbrFactory: this._getPbrTextureFactory()
                });
            }

            if (TacticalWarfare.MapPropsCovers && typeof TacticalWarfare.MapPropsCovers.setMap === 'function') {
                TacticalWarfare.MapPropsCovers.setMap(targetMapId);
            }
            if (TacticalWarfare.MapExplosivesPickups && typeof TacticalWarfare.MapExplosivesPickups.setMap === 'function') {
                TacticalWarfare.MapExplosivesPickups.setMap(targetMapId);
            }

            return targetMapId;
        }

        _getSelectedWeaponId(fallback) {
            if (GameState && typeof GameState.get === 'function') {
                const wCur = GameState.get('weapon.currentId', null);
                if (typeof wCur === 'string' && wCur.length > 0) return wCur;
                const wAct = GameState.get('weapons.activeId', null);
                if (typeof wAct === 'string' && wAct.length > 0) return wAct;
            }
            return fallback || this._activeWeaponId || 'M4A1';
        }

        _getCurrentPhase() {
            const rawPhase = (GameState && typeof GameState.get === 'function')
                ? GameState.get('phase', 'lobby')
                : 'lobby';
            return typeof rawPhase === 'string' ? rawPhase.toLowerCase() : 'lobby';
        }

        _syncLobbyShowcaseAttachments(force) {
            const lobby3d = TacticalWarfare.UiLobby3d;
            if (!lobby3d || !GameState) return;

            const weaponId = this._getSelectedWeaponId(this._activeWeaponId);
            let attachments = null;
            if (typeof GameState.get === 'function') {
                attachments = GameState.get('weapon.attachments.' + weaponId, null) ||
                    GameState.get('weapon.attachments', null);
            }
            if (!attachments && typeof GameState.getWeaponAttachments === 'function') {
                attachments = GameState.getWeaponAttachments(weaponId);
            }

            const sig = weaponId + ':' + JSON.stringify(attachments || {});
            if (!force && sig === this._lastLobbyShowcaseSig) return;
            this._lastLobbyShowcaseSig = sig;

            if (typeof lobby3d.setAttachments === 'function') {
                lobby3d.setAttachments(attachments || {});
            } else if (typeof lobby3d.applyAttachments === 'function') {
                lobby3d.applyAttachments(attachments || {});
            } else if (typeof lobby3d.refreshWeapon === 'function') {
                lobby3d.refreshWeapon();
            }
        }

        _getInputController() {
            return TacticalWarfare.InputController || TacticalWarfare.InputControls || null;
        }

        _resolveSceneAndCamera() {
            const rendererCore = TacticalWarfare.RendererCore;
            const scene = (rendererCore && typeof rendererCore.getScene === 'function' ? rendererCore.getScene() : null) ||
                (rendererCore && rendererCore.scene) ||
                null;
            const camera = (rendererCore && typeof rendererCore.getCamera === 'function' ? rendererCore.getCamera() : null) ||
                (rendererCore && rendererCore.camera) ||
                null;
            const weaponCamera = (rendererCore && typeof rendererCore.getWeaponCamera === 'function' ? rendererCore.getWeaponCamera() : null) ||
                (rendererCore && rendererCore.weaponCamera) ||
                null;

            if (camera && scene && !camera.parent) {
                scene.add(camera);
            }
            if (weaponCamera && scene && !weaponCamera.parent) {
                scene.add(weaponCamera);
            }

            return { scene, camera, weaponCamera };
        }

        _ensureHandsController(scene, camera, weaponCamera) {
            const THREE = global.THREE;
            if (!THREE || typeof TacticalWarfare.createTacticalHandsController !== 'function') {
                return null;
            }
            if (this._handsController) {
                return this._handsController;
            }

            const parentObj = weaponCamera || camera || scene;
            if (!parentObj) return null;

            if (!this._handsContainer) {
                this._handsContainer = new THREE.Group();
                this._handsContainer.name = 'FirstPersonTacticalHandsRoot';
            }
            if (this._handsContainer.parent !== parentObj) {
                parentObj.add(this._handsContainer);
            }

            this._handsController = TacticalWarfare.createTacticalHandsController(this._handsContainer, {
                weaponId: this._activeWeaponId
            });
            return this._handsController;
        }

        _setHandsVisible(visible) {
            if (this._handsContainer) {
                this._handsContainer.visible = Boolean(visible);
            }
            if (this._handsController && typeof this._handsController.setVisible === 'function') {
                this._handsController.setVisible(Boolean(visible));
            }
        }

        _setGamePhase(nextPhase) {
            if (!GameState) return;
            if (typeof GameState.setPhase === 'function') {
                GameState.setPhase(nextPhase);
            } else if (typeof GameState.set === 'function') {
                GameState.set('phase', nextPhase);
            } else if (typeof GameState.patch === 'function') {
                GameState.patch({ phase: nextPhase });
            }
        }

        _syncPlayerMovementState(moveRes, isSprinting, bobArg, dt) {
            const stepDt = clamp(typeof dt === 'number' ? dt : 0.016, 0.0001, 0.1);
            const playerMove = TacticalWarfare.PlayerMovement;
            const pos = (moveRes && moveRes.position) || (playerMove && playerMove.position) || { x: 0, y: 0, z: 0 };

            let vx = 0;
            let vy = 0;
            let vz = 0;
            if (playerMove && playerMove.velocity && typeof playerMove.velocity.x === 'number' && typeof playerMove.velocity.z === 'number') {
                vx = playerMove.velocity.x;
                vy = typeof playerMove.velocity.y === 'number' ? playerMove.velocity.y : 0;
                vz = playerMove.velocity.z;
            } else if (moveRes && moveRes.velocity && typeof moveRes.velocity.x === 'number' && typeof moveRes.velocity.z === 'number') {
                vx = moveRes.velocity.x;
                vy = typeof moveRes.velocity.y === 'number' ? moveRes.velocity.y : 0;
                vz = moveRes.velocity.z;
            }

            const horizSpeed = Math.sqrt(vx * vx + vz * vz);
            const moving = Boolean((moveRes && moveRes.isMoving) || horizSpeed > 0.12);
            const grounded = moveRes && typeof moveRes.isGrounded === 'boolean'
                ? moveRes.isGrounded
                : (playerMove && typeof playerMove.isGrounded === 'boolean' ? playerMove.isGrounded : true);
            const crouching = moveRes && typeof moveRes.isCrouching === 'boolean'
                ? moveRes.isCrouching
                : Boolean(playerMove && playerMove.isCrouching);
            const sprinting = Boolean(isSprinting && moving && !crouching);

            if (GameState && typeof GameState.set === 'function') {
                GameState.set('player.position', { x: pos.x, y: pos.y, z: pos.z });
                GameState.set('player.velocity', { x: vx, y: vy, z: vz });
                GameState.set('player.speed', horizSpeed);
                GameState.set('player.isMoving', moving);
                GameState.set('player.isGrounded', grounded);
                GameState.set('player.isCrouching', crouching);
                GameState.set('player.isSprinting', sprinting);

                const inTunnel = this._isEntityInTunnel(pos.x, pos.y, pos.z);
                GameState.set('player.inTunnel', inTunnel);
                if (inTunnel) {
                    GameState.set('player.inShadow', true);
                }

                // 同步當前所在的 10_map_buildings.js 都市分區資訊
                const bldgMod = TacticalWarfare.MapBuildings;
                if (bldgMod && typeof bldgMod.getDistrictAt === 'function') {
                    const district = bldgMod.getDistrictAt(pos.x, pos.z);
                    if (district) {
                        GameState.set('player.district', district);
                    }
                }
            }

            const cameraRig = TacticalWarfare.CameraRigShake;
            if (cameraRig) {
                if (typeof cameraRig.setMovementState === 'function') {
                    cameraRig.setMovementState({
                        isMoving: moving,
                        isSprinting: sprinting,
                        isCrouching: crouching,
                        isGrounded: grounded,
                        speed: horizSpeed,
                        bobPhase: typeof bobArg === 'number' ? bobArg : 0
                    });
                } else if (typeof cameraRig.applyMoveBob === 'function') {
                    cameraRig.applyMoveBob(horizSpeed, sprinting, crouching, stepDt);
                }
            }
        }

        _getWeaponEntries() {
            const entries = [];
            for (let i = 0; i < WEAPON_MODULES.length; i += 1) {
                const def = WEAPON_MODULES[i];
                let mod = null;
                for (let j = 0; j < def.keys.length; j += 1) {
                    if (TacticalWarfare[def.keys[j]]) {
                        mod = TacticalWarfare[def.keys[j]];
                        break;
                    }
                }
                if (mod) {
                    entries.push({ id: def.id, mod: mod });
                }
            }
            return entries;
        }

        _applyActiveWeaponVisibility(weaponId, opts) {
            const entries = this._getWeaponEntries();
            const targetId = weaponId || this._activeWeaponId || 'M4A1';
            const inCombat = this._getCurrentPhase() === 'combat';
            this._activeWeaponId = targetId;

            if (GameState && typeof GameState.set === 'function') {
                GameState.set('weapon.currentId', targetId);
                GameState.set('weapons.activeId', targetId);
            }

            if (this._handsController) {
                if (typeof this._handsController.setWeapon === 'function') {
                    this._handsController.setWeapon(targetId);
                } else if (typeof this._handsController.setWeaponId === 'function') {
                    this._handsController.setWeaponId(targetId);
                }
            }

            for (let i = 0; i < entries.length; i += 1) {
                const entry = entries[i];
                if (entry.mod && typeof entry.mod.setVisible === 'function') {
                    entry.mod.setVisible(inCombat && entry.id === targetId);
                } else if (entry.mod && entry.mod.rootGroup) {
                    entry.mod.rootGroup.visible = inCombat && entry.id === targetId;
                }
            }

            this._setHandsVisible(inCombat);

            if (TacticalWarfare.WeaponFireControl && typeof TacticalWarfare.WeaponFireControl.setActiveWeapon === 'function') {
                TacticalWarfare.WeaponFireControl.setActiveWeapon(targetId);
            }
            if (TacticalWarfare.WeaponAdsOptics && typeof TacticalWarfare.WeaponAdsOptics.setActiveWeapon === 'function') {
                TacticalWarfare.WeaponAdsOptics.setActiveWeapon(targetId);
            }
            if (TacticalWarfare.WeaponReloadInspect && typeof TacticalWarfare.WeaponReloadInspect.setActiveWeapon === 'function') {
                TacticalWarfare.WeaponReloadInspect.setActiveWeapon(targetId);
            }
            if (TacticalWarfare.UiLobby3d && (!opts || opts.syncLobby !== false)) {
                if (typeof TacticalWarfare.UiLobby3d.setWeapon === 'function') {
                    TacticalWarfare.UiLobby3d.setWeapon(targetId);
                } else if (typeof TacticalWarfare.UiLobby3d.selectWeapon === 'function') {
                    TacticalWarfare.UiLobby3d.selectWeapon(targetId);
                }
                this._syncLobbyShowcaseAttachments(true);
            }
        }

        _checkWarzoneQuickSwitchToX16() {
            if (this._isFiringRangeMode()) {
                this._warzoneX16AutoSwitched = false;
                return;
            }
            if (this._activeWeaponId === 'X16') {
                this._warzoneX16AutoSwitched = false;
                return;
            }
            if (!GameState || typeof GameState.get !== 'function') return;

            const magAmmo = GameState.get('weapon.ammo', GameState.get('weapons.magAmmo', 1));
            const reserveAmmo = GameState.get('weapon.reserve', GameState.get('weapons.reserveAmmo', 1));
            if (magAmmo <= 0 && reserveAmmo <= 0 && !this._warzoneX16AutoSwitched) {
                this._warzoneX16AutoSwitched = true;
                this._applyActiveWeaponVisibility('X16', { syncLobby: false });
                if (EventBus && Events.HUD_TOAST) {
                    EventBus.emit(Events.HUD_TOAST, {
                        text: '主武器彈藥耗盡，緊急切換至 X16 備用副武器！',
                        type: 'warning'
                    });
                }
            } else if (magAmmo > 0 || reserveAmmo > 0) {
                this._warzoneX16AutoSwitched = false;
            }
        }

        _clearEventSubscriptions() {
            for (let i = 0; i < this._unsubscribers.length; i += 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
        }

        init(options) {
            const opts = options || {};
            if (this.initialized) return this;

            const container = opts.container ||
                (typeof document !== 'undefined' ? document.getElementById('game-container') || document.body : null);

            if (TacticalWarfare.RendererCore && typeof TacticalWarfare.RendererCore.init === 'function') {
                TacticalWarfare.RendererCore.init({
                    container: container,
                    antialias: opts.antialias !== false,
                    shadows: opts.shadows !== false
                });
            }

            const { scene, camera, weaponCamera } = this._resolveSceneAndCamera();
            this.scene = scene;

            const quality = (GameState && typeof GameState.get === 'function')
                ? GameState.get('settings.graphicsQuality', 'high')
                : 'high';

            const pbrFactory = this._getPbrTextureFactory();
            if (pbrFactory && typeof pbrFactory.init === 'function') {
                pbrFactory.init({ quality: quality });
            }

            if (TacticalWarfare.AtmosphereLighting && typeof TacticalWarfare.AtmosphereLighting.init === 'function') {
                TacticalWarfare.AtmosphereLighting.init({ scene: scene, quality: quality });
            } else if (TacticalWarfare.LightingAtmosphere && typeof TacticalWarfare.LightingAtmosphere.init === 'function') {
                TacticalWarfare.LightingAtmosphere.init({ scene: scene, quality: quality });
            }

            if (TacticalWarfare.PostProcessing && typeof TacticalWarfare.PostProcessing.init === 'function') {
                TacticalWarfare.PostProcessing.init({
                    renderer: TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getRenderer ? TacticalWarfare.RendererCore.getRenderer() : null,
                    scene: scene,
                    camera: camera
                });
            }

            if (TacticalWarfare.PhysicsCollision && typeof TacticalWarfare.PhysicsCollision.init === 'function') {
                TacticalWarfare.PhysicsCollision.init({ scene: scene });
            }

            const initialMapId = this._normalizeMapId(
                opts.mapId || (GameState && typeof GameState.get === 'function' ? GameState.get('world.mapId', DEFAULT_WARZONE_MAP_ID) : DEFAULT_WARZONE_MAP_ID)
            );
            this._activeMapId = initialMapId;
            if (GameState && typeof GameState.set === 'function') {
                GameState.set('world.mapId', initialMapId);
                GameState.set('match.isFiringRange', initialMapId === 'firing_range');
            }

            // 1. 先初始化 09 地形與西側地下混凝土隧道系統
            if (TacticalWarfare.MapTerrainGround && typeof TacticalWarfare.MapTerrainGround.init === 'function') {
                TacticalWarfare.MapTerrainGround.init({
                    scene: scene,
                    mapId: initialMapId,
                    physics: TacticalWarfare.PhysicsCollision || null,
                    pbrFactory: pbrFactory
                });
            }

            // 2. 再初始化 10 超級地圖（2000x2000 七大都市分區建築群、高架橋與空間雜湊網格）
            if (TacticalWarfare.MapBuildings && typeof TacticalWarfare.MapBuildings.init === 'function') {
                TacticalWarfare.MapBuildings.init({
                    scene: scene,
                    mapId: initialMapId,
                    terrain: TacticalWarfare.MapTerrainGround || null,
                    physics: TacticalWarfare.PhysicsCollision || null,
                    pbrFactory: pbrFactory
                });
            }

            if (TacticalWarfare.MapPropsCovers && typeof TacticalWarfare.MapPropsCovers.init === 'function') {
                TacticalWarfare.MapPropsCovers.init({ scene: scene, mapId: initialMapId });
            }

            if (TacticalWarfare.MapExplosivesPickups && typeof TacticalWarfare.MapExplosivesPickups.init === 'function') {
                TacticalWarfare.MapExplosivesPickups.init({ scene: scene, mapId: initialMapId });
            }

            if (TacticalWarfare.PlayerMovement && typeof TacticalWarfare.PlayerMovement.init === 'function') {
                TacticalWarfare.PlayerMovement.init({
                    camera: camera,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: TacticalWarfare.MapTerrainGround,
                    buildings: TacticalWarfare.MapBuildings
                });
            }

            if (TacticalWarfare.PlayerHealthArmor && typeof TacticalWarfare.PlayerHealthArmor.init === 'function') {
                TacticalWarfare.PlayerHealthArmor.init();
            }

            const inputCtrl = this._getInputController();
            if (inputCtrl && typeof inputCtrl.init === 'function') {
                inputCtrl.init({ domElement: container });
            }

            if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.init === 'function') {
                TacticalWarfare.CameraRigShake.init({ camera: camera, weaponCamera: weaponCamera });
            }

            if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.init === 'function') {
                TacticalWarfare.VfxParticleEngine.init({ scene: scene });
            }

            if (TacticalWarfare.AudioFoleyEnv && typeof TacticalWarfare.AudioFoleyEnv.init === 'function') {
                TacticalWarfare.AudioFoleyEnv.init();
            }

            const initialPhase = this._getCurrentPhase();
            const showFpWeapons = initialPhase === 'combat';
            this._activeWeaponId = this._getSelectedWeaponId('M4A1');

            const weaponEntries = this._getWeaponEntries();
            for (let i = 0; i < weaponEntries.length; i += 1) {
                const entry = weaponEntries[i];
                if (typeof entry.mod.init === 'function') {
                    entry.mod.init({
                        scene: scene,
                        camera: camera,
                        weaponCamera: weaponCamera,
                        visible: showFpWeapons && entry.id === this._activeWeaponId
                    });
                } else if (typeof entry.mod.setVisible === 'function') {
                    entry.mod.setVisible(showFpWeapons && entry.id === this._activeWeaponId);
                }
            }

            this._ensureHandsController(scene, camera, weaponCamera);
            this._setHandsVisible(showFpWeapons);
            this._applyActiveWeaponVisibility(this._activeWeaponId, { syncLobby: false });

            if (TacticalWarfare.WeaponFireControl && typeof TacticalWarfare.WeaponFireControl.init === 'function') {
                TacticalWarfare.WeaponFireControl.init({
                    scene: scene,
                    camera: camera,
                    weaponCamera: weaponCamera
                });
            }

            if (TacticalWarfare.WeaponAdsOptics && typeof TacticalWarfare.WeaponAdsOptics.init === 'function') {
                TacticalWarfare.WeaponAdsOptics.init({
                    camera: camera,
                    weaponCamera: weaponCamera
                });
            }

            if (TacticalWarfare.WeaponReloadInspect && typeof TacticalWarfare.WeaponReloadInspect.init === 'function') {
                TacticalWarfare.WeaponReloadInspect.init();
            }

            if (TacticalWarfare.BallisticsDamage && typeof TacticalWarfare.BallisticsDamage.init === 'function') {
                TacticalWarfare.BallisticsDamage.init({ scene: scene });
            }

            if (TacticalWarfare.EnemyMeshManager && typeof TacticalWarfare.EnemyMeshManager.init === 'function') {
                TacticalWarfare.EnemyMeshManager.init({ scene: scene });
            }

            if (TacticalWarfare.EnemyLocomotion && typeof TacticalWarfare.EnemyLocomotion.init === 'function') {
                TacticalWarfare.EnemyLocomotion.init({
                    terrain: TacticalWarfare.MapTerrainGround,
                    buildings: TacticalWarfare.MapBuildings,
                    physics: TacticalWarfare.PhysicsCollision
                });
            }

            if (TacticalWarfare.EnemyUpperLowerIK && typeof TacticalWarfare.EnemyUpperLowerIK.init === 'function') {
                TacticalWarfare.EnemyUpperLowerIK.init();
            }

            if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.init === 'function') {
                TacticalWarfare.EnemyTacticalAI.init({
                    terrain: TacticalWarfare.MapTerrainGround,
                    buildings: TacticalWarfare.MapBuildings,
                    physics: TacticalWarfare.PhysicsCollision
                });
            }

            if (TacticalWarfare.RagdollPhysics && typeof TacticalWarfare.RagdollPhysics.init === 'function') {
                TacticalWarfare.RagdollPhysics.init({ scene: scene });
            }

            if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.init === 'function') {
                TacticalWarfare.GameModeManager.init();
            }

            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.init === 'function') {
                TacticalWarfare.UiCombatHud.init();
            }

            if (TacticalWarfare.UiKillfeedScore && typeof TacticalWarfare.UiKillfeedScore.init === 'function') {
                TacticalWarfare.UiKillfeedScore.init();
            }

            if (TacticalWarfare.UiLobby3d && typeof TacticalWarfare.UiLobby3d.init === 'function') {
                TacticalWarfare.UiLobby3d.init({
                    scene: scene,
                    camera: camera,
                    renderer: TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getRenderer ? TacticalWarfare.RendererCore.getRenderer() : null
                });
            }

            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.init === 'function') {
                TacticalWarfare.UiHudCustomizer.init();
            }

            this._bindEvents();
            this._setLobby3dActive(initialPhase === 'lobby', this._activeWeaponId);
            this.initialized = true;
            return this;
        }

        _bindEvents() {
            this._clearEventSubscriptions();
            if (!EventBus || typeof EventBus.on !== 'function') return;

            if (Events.WEAPON_FIRED) {
                this._unsubscribers.push(EventBus.on(Events.WEAPON_FIRED, (payload) => {
                    const wId = (payload && payload.weaponId) || this._activeWeaponId;
                    const kickIntensity = payload && typeof payload.intensity === 'number' ? payload.intensity : 1.0;

                    if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.addRecoil === 'function') {
                        TacticalWarfare.CameraRigShake.addRecoil(
                            (payload && payload.recoilPitch) || (wId === 'AX50' ? 0.048 : 0.018),
                            (payload && payload.recoilYaw) || ((Math.random() - 0.5) * 0.012),
                            kickIntensity
                        );
                    }

                    const optMod = TacticalWarfare.WeaponAdsOptics;
                    if (optMod && typeof optMod._triggerFireRecoilPulse === 'function') {
                        optMod._triggerFireRecoilPulse(wId === 'AX50' ? 1.35 : 0.75);
                    }

                    if (this._handsController && typeof this._handsController.triggerRecoil === 'function') {
                        this._handsController.triggerRecoil(kickIntensity);
                    }

                    const aiMod = TacticalWarfare.EnemyTacticalAI;
                    const playerMove = TacticalWarfare.PlayerMovement;
                    if (aiMod && typeof aiMod.reportGunshot === 'function' && playerMove && playerMove.position) {
                        const muzzleMod = GameState && typeof GameState.get === 'function'
                            ? GameState.get('weapon.attachments.' + wId + '.muzzle', 'none')
                            : 'none';
                        const isSuppressed = muzzleMod === 'suppressor' || muzzleMod === 'silencer';
                        const aiCfg = aiMod.config || {};
                        const supRange = (aiCfg && typeof aiCfg.suppressedAudioRange === 'number') ? aiCfg.suppressedAudioRange : 22.0;
                        const loudRange = (aiCfg && typeof aiCfg.gunshotAudioRange === 'number') ? aiCfg.gunshotAudioRange : 95.0;
                        aiMod.reportGunshot(
                            { x: playerMove.position.x, y: playerMove.position.y, z: playerMove.position.z },
                            isSuppressed ? supRange : loudRange,
                            isSuppressed
                        );
                    }
                }));
            }

            if (Events.FLASHBANG_DETONATED) {
                this._unsubscribers.push(EventBus.on(Events.FLASHBANG_DETONATED, (payload) => {
                    const intensity = payload && typeof payload.intensity === 'number' ? payload.intensity : 0.9;
                    const duration = payload && typeof payload.duration === 'number' ? payload.duration : 2.3;
                    this._triggerFlashbangBlindEffect(intensity, duration);
                }));
            }

            if (Events.ENEMY_DAMAGED) {
                this._unsubscribers.push(EventBus.on(Events.ENEMY_DAMAGED, (payload) => {
                    if (!payload || !payload.id) return;
                    const meshMgr = TacticalWarfare.EnemyMeshManager;
                    const soldier = meshMgr && typeof meshMgr.getSoldier === 'function'
                        ? meshMgr.getSoldier(payload.id)
                        : null;
                    if (soldier) {
                        soldier.hitFlinch = 1.0;
                    }
                    const ikMod = TacticalWarfare.EnemyUpperLowerIK;
                    if (ikMod) {
                        const side = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
                            ? (payload.hitDir.x >= 0 ? 1 : -1)
                            : 1;
                        const dmg = payload && typeof payload.damage === 'number' ? payload.damage : 25.0;
                        if (typeof ikMod.triggerHitFlinch === 'function') {
                            ikMod.triggerHitFlinch(payload.id, side, dmg);
                        } else if (typeof ikMod.triggerEnemyHitFlinch === 'function') {
                            ikMod.triggerEnemyHitFlinch(payload.id, side, dmg);
                        }
                    }
                }));
            }

            if (Events.ENEMY_KILLED) {
                this._unsubscribers.push(EventBus.on(Events.ENEMY_KILLED, (payload) => {
                    if (!payload || !payload.id) return;
                    const meshMgr = TacticalWarfare.EnemyMeshManager;
                    const soldier = meshMgr && typeof meshMgr.getSoldier === 'function'
                        ? meshMgr.getSoldier(payload.id)
                        : null;
                    if (soldier && TacticalWarfare.RagdollPhysics && typeof TacticalWarfare.RagdollPhysics.spawnRagdoll === 'function') {
                        TacticalWarfare.RagdollPhysics.spawnRagdoll(soldier, payload.hitDir || null, payload.impulse || 4.5);
                    }
                }));
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(EventBus.on(Events.STATE_CHANGED, (payload) => {
                    if (!payload || !payload.path) return;
                    if (payload.path === 'weapon.currentId' || payload.path === 'weapons.activeId') {
                        const nextW = this._normalizeWeaponId(payload.value);
                        if (nextW && nextW !== this._activeWeaponId) {
                            this._applyActiveWeaponVisibility(nextW, { syncLobby: true });
                        }
                    } else if (payload.path === 'world.mapId' || payload.path === 'match.isFiringRange') {
                        this._syncMapForCurrentState(false);
                    } else if (payload.path === 'phase') {
                        const nextPhase = typeof payload.value === 'string' ? payload.value.toLowerCase() : 'lobby';
                        this._setLobby3dActive(nextPhase === 'lobby', this._activeWeaponId);
                        this._applyActiveWeaponVisibility(this._activeWeaponId, { syncLobby: false });
                    }
                }));
            }
        }

        _normalizeWeaponId(rawId) {
            if (typeof rawId !== 'string') return null;
            const upper = rawId.toUpperCase();
            for (let i = 0; i < WEAPON_MODULES.length; i += 1) {
                if (WEAPON_MODULES[i].id === upper) return upper;
            }
            return null;
        }

        _throwGrenade() {
            const THREE = global.THREE;
            if (!THREE || !this.scene || this._grenadeTimer > 0) return;

            const { camera } = this._resolveSceneAndCamera();
            if (!camera) return;

            this._grenadeTimer = this._grenadeCooldown;

            const origin = new THREE.Vector3();
            camera.getWorldPosition(origin);
            const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
            origin.addScaledVector(dir, 0.55);

            const geom = new THREE.SphereGeometry(0.065, 10, 10);
            const mat = new THREE.MeshStandardMaterial({
                color: 0x3b4436,
                roughness: 0.55,
                metalness: 0.45
            });
            const mesh = new THREE.Mesh(geom, mat);
            mesh.position.copy(origin);
            mesh.castShadow = true;
            this.scene.add(mesh);

            const speed = 22.5;
            const vel = dir.clone().multiplyScalar(speed);
            vel.y += 3.2;

            this._grenades.push({
                mesh: mesh,
                pos: origin.clone(),
                vel: vel,
                fuse: 2.85,
                bounces: 0
            });
        }

        _updateGrenades(dt) {
            if (this._grenadeTimer > 0) {
                this._grenadeTimer = Math.max(0, this._grenadeTimer - dt);
            }
            if (this._grenades.length === 0) return;

            const gravity = -19.6;
            for (let i = this._grenades.length - 1; i >= 0; i -= 1) {
                const g = this._grenades[i];
                g.fuse -= dt;
                g.vel.y += gravity * dt;

                const stepVec = g.vel.clone().multiplyScalar(dt);
                const stepLen = stepVec.length();

                // 使用 10_map_buildings.js 空間射線檢測建築牆體／高架橋／天花板反彈
                if (stepLen > 1e-4) {
                    const hit = this._raycastWorldObstacle(g.pos, stepVec.clone().divideScalar(stepLen), stepLen + 0.08);
                    if (hit && hit.normal) {
                        g.pos.addScaledVector(stepVec.clone().divideScalar(stepLen), Math.max(0, hit.distance - 0.07));
                        const vn = g.vel.dot(hit.normal);
                        if (vn < 0) {
                            g.vel.addScaledVector(hit.normal, -1.55 * vn);
                            g.vel.multiplyScalar(0.72);
                            g.bounces += 1;
                        }
                    } else {
                        g.pos.add(stepVec);
                    }
                }

                const floorY = this._resolveWalkableGroundY(g.pos.x, g.pos.y, g.pos.z);
                const groundLimit = (typeof floorY === 'number' && Number.isFinite(floorY)) ? floorY + 0.07 : 0.07;

                if (g.pos.y <= groundLimit && g.vel.y < 0) {
                    g.pos.y = groundLimit;
                    g.vel.y = -g.vel.y * 0.42;
                    g.vel.x *= 0.68;
                    g.vel.z *= 0.68;
                    g.bounces += 1;
                }

                if (g.mesh) {
                    g.mesh.position.copy(g.pos);
                    g.mesh.rotation.x += dt * 8.0;
                    g.mesh.rotation.z += dt * 5.5;
                }

                if (g.fuse <= 0) {
                    this._detonateGrenade(g.pos);
                    if (g.mesh && this.scene) {
                        this.scene.remove(g.mesh);
                        if (g.mesh.geometry) g.mesh.geometry.dispose();
                        if (g.mesh.material) g.mesh.material.dispose();
                    }
                    this._grenades.splice(i, 1);
                }
            }
        }

        _detonateGrenade(pos) {
            if (!pos) return;
            if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.spawnExplosion === 'function') {
                TacticalWarfare.VfxParticleEngine.spawnExplosion(pos, 1.25);
            }
            if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.addShake === 'function') {
                TacticalWarfare.CameraRigShake.addShake(0.65, 0.42);
            }
            if (TacticalWarfare.AudioFoleyEnv && typeof TacticalWarfare.AudioFoleyEnv.playExplosion === 'function') {
                TacticalWarfare.AudioFoleyEnv.playExplosion(pos);
            }

            const meshMgr = TacticalWarfare.EnemyMeshManager;
            const soldiers = (meshMgr && typeof meshMgr.getAllSoldiers === 'function') ? meshMgr.getAllSoldiers() : [];
            const blastRadius = 11.5;

            for (let i = 0; i < soldiers.length; i += 1) {
                const s = soldiers[i];
                if (!s || s.isDead || s.health <= 0 || !s.position) continue;
                const dx = s.position.x - pos.x;
                const dy = (s.position.y + 0.9) - pos.y;
                const dz = s.position.z - pos.z;
                const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                if (dist <= blastRadius) {
                    const falloff = 1.0 - (dist / blastRadius);
                    const dmg = Math.round(145 * falloff);
                    if (TacticalWarfare.BallisticsDamage && typeof TacticalWarfare.BallisticsDamage.applyDamageToEnemy === 'function') {
                        TacticalWarfare.BallisticsDamage.applyDamageToEnemy(s.id, dmg, {
                            isExplosive: true,
                            hitDir: { x: dx / (dist || 1), y: 0.35, z: dz / (dist || 1) }
                        });
                    }
                }
            }
        }

        _clearGrenades() {
            for (let i = 0; i < this._grenades.length; i += 1) {
                const g = this._grenades[i];
                if (g && g.mesh && this.scene) {
                    this.scene.remove(g.mesh);
                    if (g.mesh.geometry) g.mesh.geometry.dispose();
                    if (g.mesh.material) g.mesh.material.dispose();
                }
            }
            this._grenades = [];
        }

        startCombat(waveNumber, opts) {
            if (!this.initialized) {
                this.init(opts);
            }

            const options = opts || {};
            if (options.mapId && GameState && typeof GameState.set === 'function') {
                GameState.set('world.mapId', this._normalizeMapId(options.mapId));
            }
            const activeMap = this._syncMapForCurrentState(true);
            const isRange = activeMap === 'firing_range';

            this._clearGrenades();
            this._clearFlashbangBlindEffect();
            clearAllEnemyEntities();

            this._setGamePhase('combat');
            this._setLobby3dActive(false, this._activeWeaponId);
            this._applyActiveWeaponVisibility(this._getSelectedWeaponId(this._activeWeaponId), { syncLobby: false });

            // 重置玩家出生點（靶場出生於靶位後方；2000x2000 超級地圖對接 10 模組安全出生點）
            const playerMove = TacticalWarfare.PlayerMovement;
            if (playerMove) {
                let spawnPos = { x: 0, y: 0, z: 10.5, yaw: 0 };
                if (!isRange && activeMap === DEFAULT_WARZONE_MAP_ID) {
                    spawnPos = this._resolveWarzonePlayerSpawn();
                } else if (activeMap === LEGACY_WARZONE_MAP_ID) {
                    spawnPos = { x: 0, y: 0, z: 18.0, yaw: 0 };
                }

                if (typeof playerMove.reset === 'function') {
                    playerMove.reset(spawnPos);
                } else if (playerMove.position) {
                    playerMove.position.x = spawnPos.x;
                    playerMove.position.y = spawnPos.y;
                    playerMove.position.z = spawnPos.z;
                }
            }

            if (TacticalWarfare.PlayerHealthArmor && typeof TacticalWarfare.PlayerHealthArmor.reset === 'function') {
                TacticalWarfare.PlayerHealthArmor.reset();
            }

            const wave = typeof waveNumber === 'number' && waveNumber > 0 ? waveNumber : 1;
            if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.startMatch === 'function') {
                TacticalWarfare.GameModeManager.startMatch({
                    mode: isRange ? 'firing_range' : 'wave_survival',
                    mapId: activeMap,
                    wave: wave
                });
            }

            // 戰區模式下依七大都市分區＋地下隧道採樣敵軍小隊
            if (!isRange && activeMap === DEFAULT_WARZONE_MAP_ID) {
                const meshMgr = TacticalWarfare.EnemyMeshManager;
                const existing = meshMgr && typeof meshMgr.getAllSoldiers === 'function' ? meshMgr.getAllSoldiers() : [];
                if (!Array.isArray(existing) || existing.length === 0) {
                    const desiredCount = clamp(4 + wave * 2, 4, 16);
                    const pPos = playerMove && playerMove.position ? playerMove.position : { x: 0, y: 0, z: 0 };
                    const pts = this._sampleRandomWarzoneSpawns(desiredCount, pPos);
                    if (meshMgr && typeof meshMgr.spawnSoldier === 'function') {
                        for (let i = 0; i < pts.length; i += 1) {
                            meshMgr.spawnSoldier(pts[i]);
                        }
                    } else {
                        ensureVisibleSoldiersBeforeMatchStart();
                    }
                }
            } else if (!isRange) {
                ensureVisibleSoldiersBeforeMatchStart();
            }

            if (!this.running) {
                this.startLoop();
            }
        }

        returnToLobby() {
            this._clearGrenades();
            this._clearFlashbangBlindEffect();
            clearAllEnemyEntities();

            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.setEditMode === 'function') {
                TacticalWarfare.UiHudCustomizer.setEditMode(false);
            }

            this._setGamePhase('lobby');
            this._setLobby3dActive(true, this._activeWeaponId);
            this._applyActiveWeaponVisibility(this._activeWeaponId, { syncLobby: false });
        }

        startLoop() {
            if (this.running) return;
            this.running = true;
            this.paused = false;
            this._lastTimeMs = typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
                ? global.performance.now()
                : Date.now();
            if (typeof global.requestAnimationFrame === 'function') {
                this.rafId = global.requestAnimationFrame(this._tick);
            }
        }

        _tick(nowMs) {
            if (!this.running) return;
            const currentMs = typeof nowMs === 'number' && !Number.isNaN(nowMs)
                ? nowMs
                : (typeof global.performance !== 'undefined' && typeof global.performance.now === 'function' ? global.performance.now() : Date.now());
            const rawDt = (currentMs - this._lastTimeMs) * 0.001;
            this._lastTimeMs = currentMs;

            if (!this.paused) {
                this.step(rawDt);
            }

            if (this.running && typeof global.requestAnimationFrame === 'function') {
                this.rafId = global.requestAnimationFrame(this._tick);
            }
        }

        stopLoop() {
            this.running = false;
            if (this.rafId !== null && typeof global.cancelAnimationFrame === 'function') {
                global.cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
        }

        setPaused(paused) {
            this.paused = Boolean(paused);
        }

        step(deltaTime) {
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const phase = this._getCurrentPhase();
            const inputCtrl = this._getInputController();

            if (inputCtrl && typeof inputCtrl.update === 'function') {
                inputCtrl.update(dt);
            }

            const isLobbyActive = phase === 'lobby' &&
                TacticalWarfare.UiLobby3d &&
                typeof TacticalWarfare.UiLobby3d.isActive === 'function' &&
                TacticalWarfare.UiLobby3d.isActive();

            if (isLobbyActive) {
                this._syncLobbyShowcaseAttachments(false);
                if (typeof TacticalWarfare.UiLobby3d.update === 'function') {
                    TacticalWarfare.UiLobby3d.update(dt);
                }
            } else if (phase === 'combat') {
                this._keepRangePlayerSafe();
                this._checkWarzoneQuickSwitchToX16();
                this._updateFlashbangBlindEffect(dt);

                const isAiming = Boolean(
                    (GameState && typeof GameState.get === 'function' && GameState.get('weapon.isAiming', false)) ||
                    (inputCtrl && inputCtrl.actions && inputCtrl.actions.ads === true)
                );
                const isSprinting = Boolean(
                    !isAiming &&
                    inputCtrl &&
                    ((typeof inputCtrl.isActionActive === 'function' && inputCtrl.isActionActive('sprint')) ||
                        (inputCtrl.actions && inputCtrl.actions.sprint === true))
                );

                let moveRes = null;
                if (TacticalWarfare.PlayerMovement && typeof TacticalWarfare.PlayerMovement.update === 'function') {
                    moveRes = TacticalWarfare.PlayerMovement.update(dt, inputCtrl, {
                        isAiming: isAiming,
                        isSprinting: isSprinting
                    });
                }

                const opticsMod = TacticalWarfare.WeaponAdsOptics;
                const opticsHandlesFov = Boolean(opticsMod && opticsMod.initialized && typeof opticsMod.update === 'function');
                if (opticsHandlesFov) {
                    opticsMod.update(dt, { isAiming: isAiming, weaponId: this._activeWeaponId });
                }

                const bobPhase = (moveRes && typeof moveRes.bobPhase === 'number') ? moveRes.bobPhase : 0;
                this._syncPlayerMovementState(moveRes, isSprinting, bobPhase, dt);

                const isReloading = Boolean(
                    GameState && typeof GameState.get === 'function' &&
                    (GameState.get('weapons.isReloading', false) || GameState.get('weapon.isReloading', false))
                );

                if (TacticalWarfare.WeaponReloadInspect && typeof TacticalWarfare.WeaponReloadInspect.update === 'function') {
                    TacticalWarfare.WeaponReloadInspect.update(dt, inputCtrl);
                }

                if (TacticalWarfare.WeaponFireControl && typeof TacticalWarfare.WeaponFireControl.update === 'function') {
                    TacticalWarfare.WeaponFireControl.update(dt, inputCtrl, {
                        isAiming: isAiming,
                        isSprinting: isSprinting,
                        isReloading: isReloading
                    });
                }

                const throwPressed = Boolean(
                    (inputCtrl && typeof inputCtrl.isActionActive === 'function' && inputCtrl.isActionActive('grenade')) ||
                    (inputCtrl && inputCtrl.actions && inputCtrl.actions.grenade === true)
                );
                if (throwPressed) {
                    this._throwGrenade();
                }
                this._updateGrenades(dt);

                if (TacticalWarfare.BallisticsDamage && typeof TacticalWarfare.BallisticsDamage.update === 'function') {
                    TacticalWarfare.BallisticsDamage.update(dt);
                }

                const activeEntry = this._getWeaponEntries().find((e) => e.id === this._activeWeaponId);
                if (activeEntry && activeEntry.mod && typeof activeEntry.mod.update === 'function') {
                    activeEntry.mod.update(dt, {
                        isAiming: isAiming,
                        isSprinting: isSprinting,
                        isReloading: isReloading
                    });
                }

                if (this._handsController && typeof this._handsController.update === 'function') {
                    this._handsController.update(dt, {
                        weaponId: this._activeWeaponId,
                        isAiming: isAiming,
                        isSprinting: isSprinting,
                        isReloading: isReloading
                    });
                } else if (typeof TacticalWarfare.updateTacticalHandsController === 'function') {
                    TacticalWarfare.updateTacticalHandsController(dt);
                }

                const playerAlive = GameState && typeof GameState.get === 'function'
                    ? GameState.get('player.isAlive', true)
                    : true;
                const playerPos = (TacticalWarfare.PlayerMovement && TacticalWarfare.PlayerMovement.position)
                    ? TacticalWarfare.PlayerMovement.position
                    : { x: 0, y: 0, z: 0 };

                const atmosMod = TacticalWarfare.AtmosphereLighting || TacticalWarfare.LightingAtmosphere;
                const isLowVisibility = Boolean(
                    (GameState && typeof GameState.get === 'function' && (GameState.get('player.inShadow', false) || GameState.get('player.inTunnel', false))) ||
                    (atmosMod && (atmosMod.isNight || atmosMod.mode === 'night' || atmosMod.preset === 'night'))
                );

                const playerCtx = {
                    position: { x: playerPos.x, y: playerPos.y, z: playerPos.z },
                    isAlive: Boolean(playerAlive),
                    isCrouching: Boolean(TacticalWarfare.PlayerMovement && TacticalWarfare.PlayerMovement.isCrouching),
                    isInTunnel: this._isEntityInTunnel(playerPos.x, playerPos.y, playerPos.z),
                    isLowVisibility: isLowVisibility
                };

                this._updateEnemySimulation(dt, playerCtx, moveRes);

                if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.update === 'function') {
                    TacticalWarfare.GameModeManager.update(dt, playerCtx);
                }

                if (TacticalWarfare.AudioFoleyEnv && typeof TacticalWarfare.AudioFoleyEnv.update === 'function') {
                    TacticalWarfare.AudioFoleyEnv.update(dt, moveRes);
                }

                if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.update === 'function') {
                    TacticalWarfare.CameraRigShake.update(dt);
                }
            }

            if (TacticalWarfare.RagdollPhysics && typeof TacticalWarfare.RagdollPhysics.update === 'function') {
                TacticalWarfare.RagdollPhysics.update(dt);
            }

            if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.update === 'function') {
                TacticalWarfare.VfxParticleEngine.update(dt);
            }

            if (TacticalWarfare.MapPropsCovers && typeof TacticalWarfare.MapPropsCovers.update === 'function') {
                TacticalWarfare.MapPropsCovers.update(dt);
            }

            if (TacticalWarfare.MapExplosivesPickups && typeof TacticalWarfare.MapExplosivesPickups.update === 'function') {
                const pPos = TacticalWarfare.PlayerMovement && TacticalWarfare.PlayerMovement.position
                    ? TacticalWarfare.PlayerMovement.position
                    : null;
                TacticalWarfare.MapExplosivesPickups.update(dt, pPos);
            }

            const activeAtmos = TacticalWarfare.AtmosphereLighting || TacticalWarfare.LightingAtmosphere;
            if (activeAtmos && typeof activeAtmos.update === 'function') {
                activeAtmos.update(dt);
            }

            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.update === 'function') {
                TacticalWarfare.UiCombatHud.update(dt);
            }

            if (TacticalWarfare.UiKillfeedScore && typeof TacticalWarfare.UiKillfeedScore.update === 'function') {
                TacticalWarfare.UiKillfeedScore.update(dt);
            }

            if (TacticalWarfare.RendererCore && typeof TacticalWarfare.RendererCore.render === 'function') {
                TacticalWarfare.RendererCore.render();
            }
        }

        dispose() {
            this.stopLoop();
            this._clearGrenades();
            this._clearFlashbangBlindEffect();
            if (this._flashbangOverlayEl && this._flashbangOverlayEl.parentNode) {
                this._flashbangOverlayEl.parentNode.removeChild(this._flashbangOverlayEl);
            }
            this._flashbangOverlayEl = null;
            if (typeof TacticalWarfare.disposeTacticalHandsController === 'function') {
                TacticalWarfare.disposeTacticalHandsController();
            }
            this._clearEventSubscriptions();
            this.scene = null;
            this.initialized = false;
        }
    }

    const mainBootstrapInstance = new MainBootstrap();

    const moduleExport = {
        MainBootstrapClass: MainBootstrap,
        instance: mainBootstrapInstance,
        DEFAULT_WARZONE_MAP_ID: DEFAULT_WARZONE_MAP_ID,
        LEGACY_WARZONE_MAP_ID: LEGACY_WARZONE_MAP_ID,
        WARZONE_WORLD_SIZE: WARZONE_WORLD_SIZE
    };

    TacticalWarfare.MainBootstrap = mainBootstrapInstance;
    TacticalWarfare.registerModule('37_main_bootstrap', moduleExport);
})(window);

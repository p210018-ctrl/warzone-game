(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('37_main_bootstrap.js must load after 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    // 與 27_enemy_upper_lower_ik.js UPPER_LOWER_IK_CONFIG 對齊（執行期亦會動態讀取 config）
    const DEFAULT_CRAB_MIN_LATERAL_SPEED = 0.16;
    const DEFAULT_CRAB_EXPLICIT_STRAFE_MIN_LATERAL_SPEED = 0.14;
    const DEFAULT_CRAB_LATERAL_TO_FORWARD_RATIO = 0.35;
    const DEFAULT_WALK_TO_RUN_START_SPEED = 2.25;
    const DEFAULT_WALK_TO_RUN_END_SPEED = 3.15;

    const WEAPON_MODULES = Object.freeze([
        { id: 'M4A1', keys: ['WeaponM4Urgi', 'WeaponM4A1', 'M4A1'] },
        { id: 'MP5', keys: ['WeaponSmgMp5', 'WeaponMp5', 'MP5'] },
        { id: 'AX50', keys: ['WeaponSniperAx50', 'WeaponAx50', 'AX50'] },
        { id: 'X16', keys: ['WeaponPistolX16', 'WeaponX16', 'X16'] }
    ]);

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function spearCycleWave(phase) {
        const s = Math.sin(phase);
        const sign = s >= 0 ? 1 : -1;
        return sign * Math.pow(Math.abs(s), 0.78) * 0.5 + 0.5;
    }

    function resolveIkConfig() {
        const ikMod = TacticalWarfare.EnemyUpperLowerIK;
        if (ikMod && (ikMod.UPPER_LOWER_IK_CONFIG || ikMod.IK_CONFIG)) {
            return ikMod.UPPER_LOWER_IK_CONFIG || ikMod.IK_CONFIG;
        }
        const regMod = (typeof TacticalWarfare.getModule === 'function'
            ? TacticalWarfare.getModule('27_enemy_upper_lower_ik')
            : (TacticalWarfare.modules && TacticalWarfare.modules['27_enemy_upper_lower_ik'])) || null;
        if (regMod && (regMod.UPPER_LOWER_IK_CONFIG || regMod.IK_CONFIG)) {
            return regMod.UPPER_LOWER_IK_CONFIG || regMod.IK_CONFIG;
        }
        return null;
    }

    function classifyCrabFromSpeeds(isMoving, forwardSpeed, rightSpeed, forcedStrafing) {
        if (!isMoving) return false;
        const ikCfg = resolveIkConfig();
        const minLateral = (ikCfg && typeof ikCfg.crabMinLateralSpeed === 'number')
            ? ikCfg.crabMinLateralSpeed
            : DEFAULT_CRAB_MIN_LATERAL_SPEED;
        const explicitMinLateral = DEFAULT_CRAB_EXPLICIT_STRAFE_MIN_LATERAL_SPEED;
        const lateralRatio = (ikCfg && typeof ikCfg.crabLateralToForwardRatio === 'number')
            ? ikCfg.crabLateralToForwardRatio
            : DEFAULT_CRAB_LATERAL_TO_FORWARD_RATIO;

        const absRight = Math.abs(rightSpeed);
        const absForward = Math.abs(forwardSpeed);
        const explicitStrafe = Boolean(forcedStrafing) && absRight >= explicitMinLateral;
        const hasEnoughLateral = absRight >= minLateral;
        const lateralRatioOk = absForward < 1e-4
            ? hasEnoughLateral
            : absRight >= absForward * lateralRatio;
        return explicitStrafe || (hasEnoughLateral && lateralRatioOk);
    }

    function resolveEnemyFallbackMoveSpeed(isCrouching, explicitRun, explicitWalk) {
        if (isCrouching) return 1.95;
        const ikCfg = resolveIkConfig();
        const walkStart = (ikCfg && typeof ikCfg.walkToRunStartSpeed === 'number')
            ? ikCfg.walkToRunStartSpeed
            : DEFAULT_WALK_TO_RUN_START_SPEED;
        const runEnd = (ikCfg && typeof ikCfg.walkToRunEndSpeed === 'number')
            ? ikCfg.walkToRunEndSpeed
            : DEFAULT_WALK_TO_RUN_END_SPEED;
        if (explicitRun && !explicitWalk) {
            return runEnd + 0.35;
        }
        if (explicitWalk && !explicitRun) {
            return Math.max(1.45, walkStart - 0.40);
        }
        return Math.max(1.65, walkStart - 0.25);
    }

    function syncCompactEnemyGaitAfterStep(soldiers, baselineMap) {
        if (!Array.isArray(soldiers)) return;
        const activeIds = new Set();

        for (let i = 0; i < soldiers.length; i = i + 1) {
            const s = soldiers[i];
            if (!s || s.alive === false) continue;
            if (s.id) activeIds.add(s.id);

            const lPivot = s.leftLegPivot || null;
            const rPivot = s.rightLegPivot || null;
            const lThigh = s.leftThighGroup || s.leftLegPivot || null;
            const rThigh = s.rightThighGroup || s.rightLegPivot || null;
            const lShin = s.leftShinGroup || s.leftKneePivot || null;
            const rShin = s.rightShinGroup || s.rightKneePivot || null;

            if (lPivot && lPivot.rotation) {
                lPivot.rotation.z = clamp(lPivot.rotation.z, -0.78, 0.78);
            }
            if (rPivot && rPivot.rotation) {
                rPivot.rotation.z = clamp(rPivot.rotation.z, -0.78, 0.78);
            }
            if (lThigh && lThigh.rotation) {
                lThigh.rotation.x = clamp(lThigh.rotation.x, -0.55, 1.85);
                lThigh.rotation.y = clamp(lThigh.rotation.y, -0.58, 0.58);
            }
            if (rThigh && rThigh.rotation) {
                rThigh.rotation.x = clamp(rThigh.rotation.x, -0.55, 1.85);
                rThigh.rotation.y = clamp(rThigh.rotation.y, -0.58, 0.58);
            }
            if (lShin && lShin.rotation) {
                lShin.rotation.x = clamp(lShin.rotation.x, -2.20, 0.08);
            }
            if (rShin && rShin.rotation) {
                rShin.rotation.x = clamp(rShin.rotation.x, -2.20, 0.08);
            }
            if (s.rootGroup && typeof s.rootGroup.updateMatrixWorld === 'function') {
                s.rootGroup.updateMatrixWorld(true);
            }
        }

        if (baselineMap && typeof baselineMap.forEach === 'function') {
            baselineMap.forEach((_, key) => {
                if (!activeIds.has(key)) {
                    baselineMap.delete(key);
                }
            });
        }
    }

    function resolveNamespaceModule(keys) {
        if (!TacticalWarfare || !Array.isArray(keys)) return null;
        for (let i = 0; i < keys.length; i = i + 1) {
            const k = keys[i];
            if (k && TacticalWarfare[k]) {
                return { key: k, mod: TacticalWarfare[k] };
            }
        }
        return null;
    }

    function isSniperScopeActive(opticsMod, weaponId, isAiming) {
        if (!isAiming || weaponId !== 'AX50' || !opticsMod) return false;
        if (typeof opticsMod._isSniperScopeEquipped === 'function') {
            return Boolean(opticsMod._isSniperScopeEquipped());
        }
        const opticId = String(opticsMod.opticId || '').toLowerCase();
        return opticId.indexOf('sniper') !== -1
            || opticId.indexOf('scope') !== -1
            || opticId.indexOf('8x') !== -1
            || opticId.indexOf('6x') !== -1
            || opticId.indexOf('5-25') !== -1;
    }

    function clearSoldierManager(meshMgr) {
        if (!meshMgr) return;
        if (typeof meshMgr.clearAll === 'function') {
            meshMgr.clearAll();
        } else if (typeof meshMgr.clearAllSoldiers === 'function') {
            meshMgr.clearAllSoldiers();
        } else if (typeof meshMgr.clear === 'function') {
            meshMgr.clear();
        }
    }

    function clearEnemyIKStates() {
        const ikMod = TacticalWarfare.EnemyUpperLowerIK;
        if (ikMod && ikMod._states && typeof ikMod._states.clear === 'function') {
            ikMod._states.clear();
        }
    }

    function getModuleMapId(mod) {
        if (!mod) return null;
        if (typeof mod.currentMapId === 'string') return mod.currentMapId;
        if (typeof mod.mapId === 'string') return mod.mapId;
        return null;
    }

    class MainBootstrap {
        constructor() {
            this.initialized = false;
            this.running = false;
            this.paused = false;

            this._rafId = null;
            this._lastTimeMs = 0;
            this._inStep = false;
            this._unsubscribers = [];

            this._activeWeaponId = 'M4A1';
            this._lastOpticId = null;
            this._lastLaserId = null;
            this._isAiming = false;
            this._baseFov = null;
            this._grenadeCooldown = 0;
            this._grenadeSeq = 1;
            this._activeGrenades = [];
            this._enemyGrenadeMeshes = new Map();
            this._grenadeGroup = null;
            this._playerFiredThisFrame = false;
            this._flashbangAlpha = 0;
            this._flashbangOverlayEl = null;
            this._spearPhase = 0;
            this._smoothSpeedRatio = 0;
            this._lastPrimaryAmmo = null;
            this._legBaselineBySoldier = new Map();

            // 防止每幀重複初始化／重建資源的快取狀態
            this._handsCtrl = null;
            this._handsInitialized = false;
            this._lastSyncedMapId = null;
            this._cachedCollisionBoxes = null;
            this._collisionBoxesCacheTime = 0;
        }

        _setLobby3dActive(active, syncWeaponId) {
            const lobby3d = TacticalWarfare.UiLobby3d;
            if (!lobby3d) return;

            const isActive = Boolean(active);
            if (typeof lobby3d.setActive === 'function') {
                lobby3d.setActive(isActive);
            }
            if (typeof lobby3d.setVisible === 'function') {
                lobby3d.setVisible(isActive);
            }
            if (lobby3d.rootGroup) {
                lobby3d.rootGroup.visible = isActive;
            }
            if (lobby3d.group) {
                lobby3d.group.visible = isActive;
            }
            if (lobby3d.showcaseGroup) {
                lobby3d.showcaseGroup.visible = isActive;
            }
            if (lobby3d.pedestalGroup) {
                lobby3d.pedestalGroup.visible = isActive;
            }

            if (isActive && syncWeaponId && typeof lobby3d.setShowcaseWeapon === 'function') {
                lobby3d.setShowcaseWeapon(syncWeaponId);
                this._syncLobbyShowcaseAttachments(true);
            }
        }

        _isFiringRangeMode() {
            if (!GameState || typeof GameState.get !== 'function') return false;
            const matchFlag = Boolean(GameState.get('match.isFiringRange', false));
            const mapId = GameState.get('world.mapId', '');
            return matchFlag || mapId === 'firing_range';
        }

        _keepRangePlayerSafe() {
            if (!this._isFiringRangeMode() || !GameState) return;
            if (typeof GameState.patch === 'function') {
                GameState.patch('player', {
                    hp: 100,
                    maxHp: 100,
                    armor: 100,
                    maxArmor: 100,
                    isDead: false,
                    alive: true
                }, true);
            }
            const healthMod = TacticalWarfare.PlayerHealthArmor;
            if (healthMod) {
                if (typeof healthMod.revive === 'function' && healthMod.isDead) {
                    healthMod.revive();
                }
                if (typeof healthMod.refill === 'function') {
                    healthMod.refill();
                } else if (typeof healthMod.setHealth === 'function') {
                    healthMod.setHealth(100);
                }
            }
        }

        _resolveEntityPos(entity) {
            if (!entity) return null;
            if (entity.position && typeof entity.position.x === 'number' && typeof entity.position.z === 'number') {
                return entity.position;
            }
            if (entity.rootGroup && entity.rootGroup.position && typeof entity.rootGroup.position.x === 'number') {
                entity.position = {
                    x: entity.rootGroup.position.x,
                    y: entity.rootGroup.position.y,
                    z: entity.rootGroup.position.z
                };
                return entity.position;
            }
            if (entity.mesh && entity.mesh.position && typeof entity.mesh.position.x === 'number') {
                entity.position = entity.mesh.position;
                return entity.position;
            }
            return null;
        }

        _resolveEntityVel(entity) {
            if (!entity) return null;
            if (entity.velocity && typeof entity.velocity.x === 'number' && typeof entity.velocity.z === 'number') {
                return entity.velocity;
            }
            if (entity.vel && typeof entity.vel.x === 'number' && typeof entity.vel.z === 'number') {
                return entity.vel;
            }
            if (typeof entity.vx === 'number' && typeof entity.vz === 'number') {
                return { x: entity.vx, z: entity.vz };
            }
            return null;
        }

        _syncEnemyMeshPosition(soldier, pos) {
            if (!soldier || !pos) return;
            const nextX = pos.x;
            const nextY = typeof pos.y === 'number' && !Number.isNaN(pos.y)
                ? clamp(pos.y, -15, 15)
                : (soldier.position && typeof soldier.position.y === 'number' ? soldier.position.y : 0);
            const nextZ = pos.z;

            if (typeof soldier.setPose === 'function') {
                soldier.setPose(
                    nextX,
                    nextY,
                    nextZ,
                    typeof soldier.yaw === 'number' ? soldier.yaw : undefined,
                    typeof soldier.isCrouching === 'boolean' ? soldier.isCrouching : undefined,
                    typeof soldier.isPeeking === 'boolean' ? soldier.isPeeking : undefined,
                    typeof soldier.peekSide === 'number' ? soldier.peekSide : undefined,
                    typeof soldier.nvgDeployed === 'boolean' ? soldier.nvgDeployed : undefined
                );
            } else if (soldier.position && soldier.position !== pos) {
                soldier.position.x = nextX;
                soldier.position.y = nextY;
                soldier.position.z = nextZ;
            }

            if (soldier.rootGroup && soldier.rootGroup.position) {
                soldier.rootGroup.position.x = nextX;
                soldier.rootGroup.position.y = nextY;
                soldier.rootGroup.position.z = nextZ;
                if (typeof soldier.yaw === 'number') {
                    soldier.rootGroup.rotation.y = soldier.yaw;
                }
            }
            if (soldier.mesh && soldier.mesh.position) {
                soldier.mesh.position.x = nextX;
                soldier.mesh.position.y = nextY;
                soldier.mesh.position.z = nextZ;
            }
            if (soldier.group && soldier.group.position) {
                soldier.group.position.x = nextX;
                soldier.group.position.y = nextY;
                soldier.group.position.z = nextZ;
            }
        }

        _writeBackEnemyPositionToSources(soldierId, pos) {
            if (!soldierId || !pos) return;
            const sources = [TacticalWarfare.EnemyTacticalAI, TacticalWarfare.EnemyWarzoneLocomotion];
            for (let i = 0; i < sources.length; i = i + 1) {
                const src = sources[i];
                if (!src) continue;
                let rec = null;
                if (typeof src.getEnemyState === 'function') {
                    rec = src.getEnemyState(soldierId);
                } else if (typeof src.getAgent === 'function') {
                    rec = src.getAgent(soldierId);
                } else if (src.states && typeof src.states.get === 'function') {
                    rec = src.states.get(soldierId);
                } else if (src.enemies && typeof src.enemies.get === 'function') {
                    rec = src.enemies.get(soldierId);
                } else if (Array.isArray(src.enemies)) {
                    rec = src.enemies.find((item) => item && item.id === soldierId) || null;
                }
                if (rec) {
                    const targetPos = rec.position || rec.pos || rec;
                    if (targetPos && typeof targetPos.x === 'number' && typeof targetPos.z === 'number') {
                        targetPos.x = pos.x;
                        targetPos.z = pos.z;
                        if (typeof pos.y === 'number' && !Number.isNaN(pos.y)) {
                            targetPos.y = clamp(pos.y, -15, 15);
                        }
                    }
                }
            }
        }

        _collectCollisionBoxes(phys, forceRefresh) {
            const now = typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
                ? global.performance.now()
                : Date.now();
            if (!forceRefresh && Array.isArray(this._cachedCollisionBoxes) && (now - this._collisionBoxesCacheTime) < 500) {
                return this._cachedCollisionBoxes;
            }

            const boxes = [];
            const seen = new Set();

            const addRawBox = (item) => {
                if (!item || seen.has(item)) return;
                seen.add(item);

                if (item.active === false || item.enabled === false || item.isObstacle === false) return;

                const b = item.box || item.aabb || item.bounds || item;
                if (typeof b.minX === 'number' && typeof b.maxX === 'number' && typeof b.minZ === 'number' && typeof b.maxZ === 'number') {
                    boxes.push({
                        minX: b.minX,
                        maxX: b.maxX,
                        minY: typeof b.minY === 'number' ? b.minY : -10,
                        maxY: typeof b.maxY === 'number' ? b.maxY : 50,
                        minZ: b.minZ,
                        maxZ: b.maxZ
                    });
                    return;
                }

                const pos = item.position || (item.mesh && item.mesh.position);
                const size = item.size || item.halfExtents || item.extents;
                if (pos && typeof pos.x === 'number' && typeof pos.z === 'number') {
                    if (size) {
                        const hx = typeof size.x === 'number' ? (size.x > 4 ? size.x * 0.5 : size.x) : 0.6;
                        const hz = typeof size.z === 'number' ? (size.z > 4 ? size.z * 0.5 : size.z) : 0.6;
                        const hy = typeof size.y === 'number' ? size.y : 3.0;
                        const baseY = typeof pos.y === 'number' ? pos.y : 0;
                        boxes.push({
                            minX: pos.x - hx,
                            maxX: pos.x + hx,
                            minY: baseY,
                            maxY: baseY + hy,
                            minZ: pos.z - hz,
                            maxZ: pos.z + hz
                        });
                        return;
                    }
                    const rad = typeof item.radius === 'number' ? item.radius : (typeof item.halfExtent === 'number' ? item.halfExtent : 0.55);
                    const h = typeof item.height === 'number' ? item.height : 2.5;
                    const baseY = typeof pos.y === 'number' ? pos.y : 0;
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

            const addCollection = (col) => {
                if (!col) return;
                if (Array.isArray(col)) {
                    for (let i = 0; i < col.length; i = i + 1) {
                        addRawBox(col[i]);
                    }
                } else if (typeof col.forEach === 'function') {
                    col.forEach((v) => addRawBox(v));
                }
            };

            if (phys) {
                if (typeof phys.getObstacles === 'function') addCollection(phys.getObstacles());
                if (typeof phys.getColliders === 'function') addCollection(phys.getColliders());
                if (typeof phys.getBoxes === 'function') addCollection(phys.getBoxes());
                addCollection(phys.obstacles);
                addCollection(phys.colliders);
                addCollection(phys.boxes);
                addCollection(phys.staticBoxes);
            }

            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod) {
                if (typeof bldgMod.getColliders === 'function') addCollection(bldgMod.getColliders());
                if (typeof bldgMod.getObstacles === 'function') addCollection(bldgMod.getObstacles());
                if (typeof bldgMod.getBuildings === 'function') addCollection(bldgMod.getBuildings());
                addCollection(bldgMod.colliders);
                addCollection(bldgMod.obstacles);
                addCollection(bldgMod.buildings);
            }

            const propsMod = TacticalWarfare.MapPropsCovers;
            if (propsMod) {
                if (typeof propsMod.getColliders === 'function') addCollection(propsMod.getColliders());
                if (typeof propsMod.getObstacles === 'function') addCollection(propsMod.getObstacles());
                if (typeof propsMod.getCovers === 'function') addCollection(propsMod.getCovers());
                addCollection(propsMod.colliders);
                addCollection(propsMod.obstacles);
                addCollection(propsMod.covers);
            }

            this._cachedCollisionBoxes = boxes;
            this._collisionBoxesCacheTime = now;
            return boxes;
        }

        _pushCircleOutOfAabb(pos, vel, radius, height, boxes) {
            if (!pos || !Array.isArray(boxes) || boxes.length === 0) return false;
            let moved = false;
            const feetY = typeof pos.y === 'number' ? pos.y : 0;
            const topY = feetY + (height || 1.72);

            for (let pass = 0; pass < 2; pass = pass + 1) {
                for (let i = 0; i < boxes.length; i = i + 1) {
                    const b = boxes[i];
                    if (topY < b.minY || feetY > b.maxY) continue;

                    const closestX = clamp(pos.x, b.minX, b.maxX);
                    const closestZ = clamp(pos.z, b.minZ, b.maxZ);
                    const dx = pos.x - closestX;
                    const dz = pos.z - closestZ;
                    const distSq = dx * dx + dz * dz;

                    if (distSq < radius * radius) {
                        moved = true;
                        const dist = Math.sqrt(distSq);
                        let nx = 0;
                        let nz = 0;
                        let pen = 0;

                        if (dist > 1e-5) {
                            nx = dx / dist;
                            nz = dz / dist;
                            pen = radius - dist;
                        } else {
                            const dLeft = Math.abs(pos.x - b.minX);
                            const dRight = Math.abs(b.maxX - pos.x);
                            const dBack = Math.abs(pos.z - b.minZ);
                            const dFront = Math.abs(b.maxZ - pos.z);
                            const minEdge = Math.min(dLeft, dRight, dBack, dFront);

                            if (minEdge === dLeft) {
                                nx = -1;
                                pen = dLeft + radius;
                            } else if (minEdge === dRight) {
                                nx = 1;
                                pen = dRight + radius;
                            } else if (minEdge === dBack) {
                                nz = -1;
                                pen = dBack + radius;
                            } else {
                                nz = 1;
                                pen = dFront + radius;
                            }
                        }

                        pos.x += nx * (pen + 0.004);
                        pos.z += nz * (pen + 0.004);

                        if (vel && typeof vel.x === 'number' && typeof vel.z === 'number') {
                            const vn = vel.x * nx + vel.z * nz;
                            if (vn < 0) {
                                vel.x -= nx * vn;
                                vel.z -= nz * vn;
                            }
                        }
                    }
                }
            }

            return moved;
        }

        _resolveObstacleCollisionForPos(phys, pos, vel, radius, height, boxes) {
            if (!pos) return false;
            let adjusted = false;
            const charHeight = height || 1.72;

            if (phys) {
                if (typeof phys.resolveCircleObstacles === 'function') {
                    const res = phys.resolveCircleObstacles(pos, radius, vel, charHeight);
                    if (res && typeof res.x === 'number' && typeof res.z === 'number') {
                        if (Math.abs(res.x - pos.x) > 1e-5 || Math.abs(res.z - pos.z) > 1e-5) {
                            pos.x = res.x;
                            pos.z = res.z;
                            adjusted = true;
                        }
                    } else if (res === true) {
                        adjusted = true;
                    }
                } else if (typeof phys.resolveWorldCollision === 'function') {
                    const res = phys.resolveWorldCollision(pos, radius, vel, charHeight);
                    if (res && typeof res.x === 'number' && typeof res.z === 'number') {
                        if (Math.abs(res.x - pos.x) > 1e-5 || Math.abs(res.z - pos.z) > 1e-5) {
                            pos.x = res.x;
                            pos.z = res.z;
                            adjusted = true;
                        }
                    } else if (res === true) {
                        adjusted = true;
                    }
                } else if (typeof phys.pushOutOfObstacles === 'function') {
                    const moved = phys.pushOutOfObstacles(pos, radius, vel);
                    if (moved) adjusted = true;
                }
            }

            if (Array.isArray(boxes) && boxes.length > 0 && this._pushCircleOutOfAabb(pos, vel, radius, charHeight, boxes)) {
                adjusted = true;
            }

            const groundMod = TacticalWarfare.MapTerrainGround;
            let gy = 0;
            if (groundMod && typeof groundMod.getHeightAt === 'function') {
                const h = groundMod.getHeightAt(pos.x, pos.z);
                if (typeof h === 'number' && !Number.isNaN(h) && Math.abs(h) < 15) {
                    gy = h;
                }
            }
            if (typeof pos.y !== 'number' || Number.isNaN(pos.y) || Math.abs(pos.y - gy) > 0.05) {
                pos.y = gy;
                adjusted = true;
            }

            return adjusted;
        }

        _resolveCharacterEntityCollisions(moveRes) {
            const phys = TacticalWarfare.PhysicsCollision;
            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (!meshMgr || typeof meshMgr.getAllSoldiers !== 'function') return false;

            const allSoldiers = meshMgr.getAllSoldiers();
            if (!Array.isArray(allSoldiers) || allSoldiers.length === 0) return false;

            const boxes = this._collectCollisionBoxes(phys, false);
            const aliveSoldiers = [];
            for (let i = 0; i < allSoldiers.length; i = i + 1) {
                const s = allSoldiers[i];
                if (!s || s.alive === false) continue;
                const sPos = this._resolveEntityPos(s);
                if (!sPos) continue;
                aliveSoldiers.push(s);
            }

            const playerMod = TacticalWarfare.PlayerMovement;
            const playerPos = (moveRes && moveRes.position)
                || (playerMod && playerMod.position)
                || null;
            const playerVel = (moveRes && moveRes.velocity)
                || (playerMod && playerMod.velocity)
                || null;
            const playerRadius = (phys && phys.PHYSICS_CONFIG && phys.PHYSICS_CONFIG.playerRadius) || 0.46;
            const enemyRadius = Math.max(
                (phys && phys.PHYSICS_CONFIG && phys.PHYSICS_CONFIG.enemyRadius) || 0.48,
                (meshMgr.SOLDIER_SPECS && meshMgr.SOLDIER_SPECS.radius) || 0.46,
                0.50
            );

            let anyEnemyMoved = false;
            let playerMoved = false;
            const prevPX = playerPos ? playerPos.x : 0;
            const prevPZ = playerPos ? playerPos.z : 0;

            for (let i = 0; i < aliveSoldiers.length; i = i + 1) {
                const sA = aliveSoldiers[i];
                const posA = this._resolveEntityPos(sA);
                const velA = this._resolveEntityVel(sA);
                const rA = typeof sA.radius === 'number' ? Math.max(sA.radius, enemyRadius) : enemyRadius;
                const prevAX = posA.x;
                const prevAZ = posA.z;
                const prevAY = typeof posA.y === 'number' ? posA.y : 0;

                if (phys && typeof phys.resolveEntityPairSeparation === 'function' && playerPos) {
                    const hitPlayer = phys.resolveEntityPairSeparation(
                        playerPos,
                        playerVel,
                        playerRadius,
                        posA,
                        velA,
                        rA,
                        0.65
                    );
                    if (hitPlayer) {
                        playerMoved = true;
                        anyEnemyMoved = true;
                    }
                }

                for (let j = i + 1; j < aliveSoldiers.length; j = j + 1) {
                    const sB = aliveSoldiers[j];
                    const posB = this._resolveEntityPos(sB);
                    const velB = this._resolveEntityVel(sB);
                    const rB = typeof sB.radius === 'number' ? Math.max(sB.radius, enemyRadius) : enemyRadius;
                    const prevBX = posB.x;
                    const prevBZ = posB.z;
                    const prevBY = typeof posB.y === 'number' ? posB.y : 0;

                    if (phys && typeof phys.resolveEntityPairSeparation === 'function') {
                        const separated = phys.resolveEntityPairSeparation(
                            posA,
                            velA,
                            rA,
                            posB,
                            velB,
                            rB,
                            0.5
                        );
                        if (separated) {
                            anyEnemyMoved = true;
                        }
                    }

                    const obsB = this._resolveObstacleCollisionForPos(phys, posB, velB, rB, 1.72, boxes);
                    const curBY = typeof posB.y === 'number' ? posB.y : 0;
                    if (obsB || posB.x !== prevBX || posB.z !== prevBZ || curBY !== prevBY) {
                        anyEnemyMoved = true;
                        this._syncEnemyMeshPosition(sB, posB);
                        this._writeBackEnemyPositionToSources(sB.id, posB);
                    }
                }

                const obsA = this._resolveObstacleCollisionForPos(phys, posA, velA, rA, 1.72, boxes);
                const curAY = typeof posA.y === 'number' ? posA.y : 0;
                if (obsA || posA.x !== prevAX || posA.z !== prevAZ || curAY !== prevAY) {
                    anyEnemyMoved = true;
                    this._syncEnemyMeshPosition(sA, posA);
                    this._writeBackEnemyPositionToSources(sA.id, posA);
                }
            }

            if (playerMoved && playerPos) {
                const dx = playerPos.x - prevPX;
                const dz = playerPos.z - prevPZ;
                if (playerMod && playerMod.position && playerMod.position !== playerPos) {
                    playerMod.position.x = playerPos.x;
                    playerMod.position.z = playerPos.z;
                }
                if (playerMod && playerMod.eyePosition && typeof playerMod.eyePosition.x === 'number' && typeof playerMod.eyePosition.z === 'number') {
                    playerMod.eyePosition.x += dx;
                    playerMod.eyePosition.z += dz;
                }
                if (moveRes && moveRes.eyePosition && typeof moveRes.eyePosition.x === 'number' && typeof moveRes.eyePosition.z === 'number') {
                    moveRes.eyePosition.x += dx;
                    moveRes.eyePosition.z += dz;
                }
                const resolvedView = this._resolveSceneAndCamera();
                if (resolvedView.camera && resolvedView.camera.position) {
                    resolvedView.camera.position.x += dx;
                    resolvedView.camera.position.z += dz;
                }
            }

            return anyEnemyMoved;
        }

        _amplifyThighPushBack(soldiers) {
            syncCompactEnemyGaitAfterStep(soldiers, this._legBaselineBySoldier);
        }

        _syncEnemyMatricesAfterIk(soldiers) {
            syncCompactEnemyGaitAfterStep(soldiers, this._legBaselineBySoldier);
        }

        _updateEnemySimulation(dt, playerCtx, moveRes) {
            const aiMod = TacticalWarfare.EnemyTacticalAI;
            const locoMod = TacticalWarfare.EnemyWarzoneLocomotion;
            const meshMgr = TacticalWarfare.EnemySoldierMesh;

            if (aiMod && typeof aiMod.update === 'function') {
                aiMod.update(dt, playerCtx);
            }

            if (locoMod && typeof locoMod.update === 'function') {
                const snapList = (meshMgr && typeof meshMgr.getAllSoldiers === 'function')
                    ? meshMgr.getAllSoldiers().map((s) => {
                        const ag = aiMod && typeof aiMod.getAgent === 'function' ? aiMod.getAgent(s.id) : null;
                        const aiSt = aiMod && typeof aiMod.getEnemyState === 'function' ? aiMod.getEnemyState(s.id) : null;
                        const aiManaged = Boolean(ag && ag.alive !== false);
                        const keepAiStrafe = Boolean(
                            aiManaged ||
                            (ag && (ag.isStrafing || ag.isCrabStrafing || ag.crabGaitActive || ag.hasDirectSight || ag.hasLineOfSight || (ag.lastKnownPlayerPos && ag.memoryTimer > 0))) ||
                            (aiSt && (aiSt.isStrafing || aiSt.isCrabStrafing || aiSt.hasDirectSight || aiSt.hasLineOfSight || aiSt.hasTarget))
                        );
                        const aiPos = ag && ag.position ? ag.position : (s && s.position ? s.position : null);
                        const aiVel = ag && ag.velocity
                            ? { x: ag.velocity.x || 0, y: ag.velocity.y || 0, z: ag.velocity.z || 0 }
                            : (s && s.velocity ? { x: s.velocity.x || 0, y: s.velocity.y || 0, z: s.velocity.z || 0 } : { x: 0, y: 0, z: 0 });
                        const aiSpeed = ag && typeof ag.horizontalSpeed === 'number'
                            ? ag.horizontalSpeed
                            : (typeof s.moveSpeed === 'number' ? s.moveSpeed : Math.hypot(aiVel.x, aiVel.z));
                        const aiForward = ag && typeof ag.forwardSpeed === 'number'
                            ? ag.forwardSpeed
                            : (typeof s.forwardSpeed === 'number' ? s.forwardSpeed : undefined);
                        const aiRight = ag && typeof ag.lateralSpeed === 'number'
                            ? ag.lateralSpeed
                            : (typeof s.rightSpeed === 'number' ? s.rightSpeed : 0);
                        const aiStrafing = Boolean(
                            (ag && (ag.crabGaitActive || ag.isCrabStrafing || ag.isStrafing)) ||
                            (aiSt && (aiSt.isCrabStrafing || aiSt.isStrafing)) ||
                            s.isStrafing
                        );
                        const aiSprinting = ag && typeof ag.isSprinting === 'boolean'
                            ? ag.isSprinting
                            : (typeof s.isSprinting === 'boolean' ? s.isSprinting : undefined);
                        const aiCrouching = ag && typeof ag.isCrouching === 'boolean'
                            ? ag.isCrouching
                            : (typeof s.isCrouching === 'boolean' ? s.isCrouching : undefined);
                        const aiRolling = ag && typeof ag.isRolling === 'boolean'
                            ? ag.isRolling
                            : (typeof s.isRolling === 'boolean' ? s.isRolling : undefined);
                        const aiYaw = ag && typeof ag.yaw === 'number'
                            ? ag.yaw
                            : (s && typeof s.yaw === 'number' ? s.yaw : 0);

                        return {
                            soldier: s,
                            keepAiStrafe: keepAiStrafe,
                            pos: aiPos ? { x: aiPos.x, y: aiPos.y, z: aiPos.z } : null,
                            vel: aiVel,
                            speed: aiSpeed,
                            forwardSpeed: aiForward,
                            rightSpeed: aiRight,
                            isStrafing: aiStrafing,
                            isSprinting: aiSprinting,
                            isRunning: typeof s.isRunning === 'boolean' ? s.isRunning : aiSprinting,
                            isWalking: typeof s.isWalking === 'boolean' ? s.isWalking : (aiSpeed > 0.08 && !aiSprinting),
                            isCrouching: aiCrouching,
                            isRolling: aiRolling,
                            yaw: aiYaw
                        };
                    })
                    : [];

                locoMod.update(dt, playerCtx);

                for (let i = 0; i < snapList.length; i = i + 1) {
                    const item = snapList[i];
                    const s = item.soldier;
                    if (!s || s.alive === false) continue;

                    if (item.keepAiStrafe && item.pos) {
                        s.position.x = item.pos.x;
                        s.position.y = item.pos.y;
                        s.position.z = item.pos.z;
                        s.velocity = item.vel;
                        s.moveSpeed = item.speed;
                        if (typeof item.forwardSpeed === 'number') {
                            s.forwardSpeed = item.forwardSpeed;
                        }
                        s.rightSpeed = item.rightSpeed;
                        s.isStrafing = item.isStrafing;
                        if (typeof item.isSprinting === 'boolean') {
                            s.isSprinting = item.isSprinting;
                        }
                        if (typeof item.isRunning === 'boolean') {
                            s.isRunning = item.isRunning;
                        }
                        if (typeof item.isWalking === 'boolean') {
                            s.isWalking = item.isWalking;
                        }
                        if (typeof item.isCrouching === 'boolean') {
                            s.isCrouching = item.isCrouching;
                        }
                        if (typeof item.isRolling === 'boolean') {
                            s.isRolling = item.isRolling;
                        }
                        s.yaw = item.yaw;
                        if (s.rootGroup && s.rootGroup.position) {
                            s.rootGroup.position.set(s.position.x, s.position.y, s.position.z);
                            s.rootGroup.rotation.y = s.yaw;
                        }
                    } else {
                        const curVx = s.velocity && typeof s.velocity.x === 'number' ? s.velocity.x : 0;
                        const curVz = s.velocity && typeof s.velocity.z === 'number' ? s.velocity.z : 0;
                        if (Math.hypot(curVx, curVz) < 0.05 && Math.hypot(item.vel.x, item.vel.z) >= 0.05) {
                            s.velocity = item.vel;
                        }
                        if (typeof s.yaw !== 'number' || Number.isNaN(s.yaw)) {
                            s.yaw = item.yaw;
                        }
                    }
                }
            }

            if (meshMgr && typeof meshMgr.update === 'function') {
                meshMgr.update(dt);
            }

            this._updateEnemyUpperLowerIK(dt, playerCtx);

            const enemyMovedByCollision = this._resolveCharacterEntityCollisions(moveRes);
            if (enemyMovedByCollision && meshMgr && typeof meshMgr.getAllSoldiers === 'function') {
                this._syncEnemyMatricesAfterIk(meshMgr.getAllSoldiers());
            }
        }

        _updateEnemyUpperLowerIK(dt, playerCtx) {
            const ikMod = TacticalWarfare.EnemyUpperLowerIK;
            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (!ikMod || typeof ikMod.updateBatch !== 'function' || !meshMgr || typeof meshMgr.getAllSoldiers !== 'function') {
                return;
            }

            const soldiers = meshMgr.getAllSoldiers();
            if (!Array.isArray(soldiers) || soldiers.length === 0) return;

            const aimTarget = (playerCtx && (playerCtx.eyePosition || playerCtx.position)) || null;
            const playerAlive = !playerCtx || playerCtx.alive !== false;
            const contextsById = new Map();
            const aiMod = TacticalWarfare.EnemyTacticalAI;
            const locoMod = TacticalWarfare.EnemyWarzoneLocomotion;

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || s.alive === false || !s.id) continue;

                let aiState = null;
                let aiAgent = null;
                if (aiMod) {
                    if (typeof aiMod.getEnemyState === 'function') {
                        aiState = aiMod.getEnemyState(s.id);
                    }
                    if (typeof aiMod.getAgent === 'function') {
                        aiAgent = aiMod.getAgent(s.id);
                    }
                    if (!aiState && aiAgent) {
                        aiState = aiAgent;
                    } else if (!aiState && aiMod.states && typeof aiMod.states.get === 'function') {
                        aiState = aiMod.states.get(s.id);
                    } else if (!aiState && aiMod.enemies && typeof aiMod.enemies.get === 'function') {
                        aiState = aiMod.enemies.get(s.id);
                    }
                }
                const tacticalPose = s.tacticalPose || (s.userData && s.userData.tacticalPose) || null;

                let locoState = null;
                if (locoMod) {
                    if (typeof locoMod.getEnemyState === 'function') {
                        locoState = locoMod.getEnemyState(s.id);
                    } else if (locoMod.states && typeof locoMod.states.get === 'function') {
                        locoState = locoMod.states.get(s.id);
                    } else if (locoMod.enemies && typeof locoMod.enemies.get === 'function') {
                        locoState = locoMod.enemies.get(s.id);
                    }
                }

                let rawVel = this._resolveEntityVel(s)
                    || (aiAgent && aiAgent.velocity)
                    || (aiState && (aiState.velocity || aiState.vel))
                    || (locoState && (locoState.velocity || locoState.vel))
                    || null;

                let moveSpeed = typeof s.moveSpeed === 'number' && !Number.isNaN(s.moveSpeed) ? s.moveSpeed : 0;
                if (aiAgent && typeof aiAgent.horizontalSpeed === 'number' && !Number.isNaN(aiAgent.horizontalSpeed) && aiAgent.horizontalSpeed > moveSpeed) {
                    moveSpeed = aiAgent.horizontalSpeed;
                }
                if (aiState && typeof aiState.speed === 'number' && !Number.isNaN(aiState.speed) && aiState.speed > moveSpeed) {
                    moveSpeed = aiState.speed;
                }
                if (locoState && typeof locoState.speed === 'number' && !Number.isNaN(locoState.speed) && locoState.speed > moveSpeed) {
                    moveSpeed = locoState.speed;
                }
                if (rawVel && typeof rawVel.x === 'number' && typeof rawVel.z === 'number') {
                    const horiz = Math.hypot(rawVel.x, rawVel.z);
                    if (horiz > moveSpeed) moveSpeed = horiz;
                }

                const isRolling = Boolean(
                    s.isRolling ||
                    (aiAgent && aiAgent.isRolling) ||
                    (aiState && aiState.isRolling) ||
                    (tacticalPose && tacticalPose.isRolling)
                );
                const isCrouching = Boolean(
                    s.isCrouching ||
                    isRolling ||
                    (aiAgent && aiAgent.isCrouching) ||
                    (aiState && aiState.isCrouching) ||
                    (locoState && locoState.isCrouching)
                );
                const isSliding = Boolean(
                    s.isSliding ||
                    isRolling ||
                    (aiState && aiState.isSliding) ||
                    (locoState && locoState.isSliding)
                );

                const forcedStrafing = Boolean(
                    s.isStrafing ||
                    (aiAgent && (aiAgent.crabGaitActive || aiAgent.isCrabStrafing)) ||
                    (aiState && (aiState.isCrabStrafing || aiState.isStrafing))
                );
                const explicitSprinting = Boolean(
                    s.isSprinting ||
                    (aiState && (aiState.isSprinting || aiState.sprinting)) ||
                    (locoState && (locoState.isSprinting || locoState.sprinting))
                );
                const explicitRunning = Boolean(
                    s.isRunning ||
                    (aiState && (aiState.isRunning || aiState.running)) ||
                    (locoState && (locoState.isRunning || locoState.running))
                );
                const explicitRun = explicitSprinting || explicitRunning;
                const explicitWalk = Boolean(
                    s.isWalking ||
                    (aiState && (aiState.isWalking || aiState.walking)) ||
                    (locoState && (locoState.isWalking || locoState.walking))
                );
                const movingFlag = Boolean(
                    s.isMoving ||
                    forcedStrafing ||
                    explicitRun ||
                    explicitWalk ||
                    (aiState && (aiState.isMoving || aiState.moving)) ||
                    (locoState && (locoState.isMoving || locoState.moving))
                );
                if (moveSpeed <= 0.05 && movingFlag) {
                    moveSpeed = resolveEnemyFallbackMoveSpeed(isCrouching, explicitRun, explicitWalk);
                }

                const yaw = (s.rootGroup && s.rootGroup.rotation && typeof s.rootGroup.rotation.y === 'number')
                    ? s.rootGroup.rotation.y
                    : (typeof s.yaw === 'number' ? s.yaw : 0);

                const fwdX = -Math.sin(yaw);
                const fwdZ = -Math.cos(yaw);
                const rightX = Math.cos(yaw);
                const rightZ = -Math.sin(yaw);

                const ikState = (ikMod && ikMod._states && typeof ikMod._states.get === 'function')
                    ? ikMod._states.get(s.id)
                    : null;
                const fallbackStrafeDir = (ikState && typeof ikState.crabDir === 'number' && ikState.crabDir !== 0)
                    ? (ikState.crabDir >= 0 ? 1 : -1)
                    : 1;
                const aiStrafeDir = (aiAgent && typeof aiAgent.strafeDir === 'number' && aiAgent.strafeDir !== 0)
                    ? aiAgent.strafeDir
                    : ((aiState && typeof aiState.strafeDir === 'number' && aiState.strafeDir !== 0) ? aiState.strafeDir : 0);
                const aiLatSpeed = (aiAgent && typeof aiAgent.lateralSpeed === 'number')
                    ? aiAgent.lateralSpeed
                    : ((aiState && typeof aiState.rightSpeed === 'number') ? aiState.rightSpeed : 0);
                const strafeDirSign = aiStrafeDir !== 0
                    ? (aiStrafeDir >= 0 ? 1 : -1)
                    : (typeof s.rightSpeed === 'number' && Math.abs(s.rightSpeed) > 0.05
                        ? (s.rightSpeed >= 0 ? 1 : -1)
                        : (Math.abs(aiLatSpeed) > 0.05
                            ? (aiLatSpeed >= 0 ? 1 : -1)
                            : fallbackStrafeDir));

                if ((!rawVel || Math.hypot(rawVel.x || 0, rawVel.z || 0) <= 0.05) && moveSpeed > 0.05) {
                    if (forcedStrafing) {
                        rawVel = {
                            x: rightX * strafeDirSign * moveSpeed,
                            z: rightZ * strafeDirSign * moveSpeed
                        };
                    } else {
                        rawVel = {
                            x: fwdX * moveSpeed,
                            z: fwdZ * moveSpeed
                        };
                    }
                }

                const vx = rawVel && typeof rawVel.x === 'number' ? rawVel.x : 0;
                const vz = rawVel && typeof rawVel.z === 'number' ? rawVel.z : 0;
                const forwardSpeed = vx * fwdX + vz * fwdZ;
                let rightSpeed = vx * rightX + vz * rightZ;

                if (Math.abs(rightSpeed) <= 0.05) {
                    if (typeof s.rightSpeed === 'number' && Math.abs(s.rightSpeed) > 0.05) {
                        rightSpeed = s.rightSpeed;
                    } else if (aiState && typeof aiState.rightSpeed === 'number' && Math.abs(aiState.rightSpeed) > 0.05) {
                        rightSpeed = aiState.rightSpeed;
                    } else if (forcedStrafing && moveSpeed > 0.08) {
                        rightSpeed = strafeDirSign * moveSpeed;
                    }
                }

                const isMoving = movingFlag || moveSpeed > 0.08 || isSliding;
                const isCrab = classifyCrabFromSpeeds(isMoving, forwardSpeed, rightSpeed, forcedStrafing);
                const isForward = isMoving && !isCrab;
                const isBackward = false;

                const hasDirectLos = Boolean(
                    (aiState && (aiState.hasDirectSight || aiState.hasLineOfSight)) ||
                    (aiAgent && (aiAgent.hasDirectSight || aiAgent.hasLineOfSight))
                );
                const hasMemoryTarget = Boolean(
                    (aiState && (aiState.predictedTargetPos || aiState.lastKnownPlayerPos)) ||
                    (aiAgent && ((aiAgent.lastKnownPlayerPos && aiAgent.memoryTimer > 0) || aiAgent.predictedTargetPos))
                );
                const aiAlertLevel = (aiState && aiState.alertLevel) || (aiAgent && aiAgent.alertLevel) || null;
                const aiAware = (aiState || aiAgent)
                    ? Boolean(
                        hasDirectLos ||
                        hasMemoryTarget ||
                        (aiState && aiState.hasTarget === true) ||
                        (aiAlertLevel && aiAlertLevel !== 'unaware')
                    )
                    : true;
                const resolvedAimTarget = hasDirectLos
                    ? (s.aimTarget || (aiAgent && aiAgent.desiredLookPos) || aimTarget)
                    : (s.aimTarget || (aiAgent && aiAgent.desiredLookPos) || (aiState && (aiState.predictedTargetPos || aiState.lastKnownPlayerPos)) || null);
                const hasTarget = Boolean(resolvedAimTarget && playerAlive && aiAware);

                contextsById.set(s.id, {
                    id: s.id,
                    yaw: yaw,
                    moveSpeed: moveSpeed,
                    speedRatio: clamp(moveSpeed / 3.8, 0, 1.25),
                    velocity: rawVel,
                    moveVelocity: rawVel,
                    forwardSpeed: forwardSpeed,
                    rightSpeed: rightSpeed,
                    isMoving: isMoving,
                    isForward: isForward,
                    isBackward: isBackward,
                    isStrafing: forcedStrafing,
                    isCrab: forcedStrafing && isCrab,
                    isCrouching: isCrouching,
                    isSliding: isSliding,
                    isRolling: isRolling,
                    rollProgress: (tacticalPose && typeof tacticalPose.rollProgress === 'number')
                        ? tacticalPose.rollProgress
                        : ((aiAgent && typeof aiAgent.rollProgress === 'number') ? aiAgent.rollProgress : 0),
                    isSprinting: Boolean(isForward && !isCrouching && !isSliding && explicitSprinting && !explicitWalk),
                    isRunning: Boolean(isForward && !isCrouching && !isSliding && explicitRun && !explicitWalk),
                    isWalking: Boolean(isForward && !isCrouching && !isSliding && explicitWalk && !explicitRun),
                    isPeeking: Boolean(
                        s.isPeeking ||
                        (tacticalPose && tacticalPose.peekWeight > 0.15) ||
                        (aiState && (aiState.isPeeking || aiState.peek || (aiState.coverSubstate && aiState.coverSubstate.indexOf('peek_') === 0))) ||
                        (locoState && (locoState.isPeeking || locoState.peek))
                    ),
                    peekSide: typeof s.peekSide === 'number' && s.peekSide !== 0
                        ? s.peekSide
                        : ((tacticalPose && typeof tacticalPose.peekSide === 'number' && tacticalPose.peekSide !== 0)
                            ? tacticalPose.peekSide
                            : ((aiState && typeof aiState.peekSide === 'number') ? aiState.peekSide : 1)),
                    peekWeight: (tacticalPose && typeof tacticalPose.peekWeight === 'number')
                        ? tacticalPose.peekWeight
                        : ((aiAgent && typeof aiAgent.peekWeight === 'number') ? aiAgent.peekWeight : 0),
                    crouchWeight: (tacticalPose && typeof tacticalPose.crouchWeight === 'number')
                        ? tacticalPose.crouchWeight
                        : ((aiAgent && typeof aiAgent.crouchWeight === 'number') ? aiAgent.crouchWeight : (isCrouching ? 1 : 0)),
                    aimWeight: (tacticalPose && typeof tacticalPose.aimWeight === 'number')
                        ? tacticalPose.aimWeight
                        : ((aiAgent && typeof aiAgent.aimWeight === 'number') ? aiAgent.aimWeight : (hasTarget ? 1 : 0)),
                    aimPitch: (tacticalPose && typeof tacticalPose.aimPitch === 'number')
                        ? tacticalPose.aimPitch
                        : ((aiAgent && typeof aiAgent.aimPitch === 'number') ? aiAgent.aimPitch : 0),
                    isBlindFiring: Boolean(
                        s.isBlindFiring ||
                        (tacticalPose && tacticalPose.isBlindFiring) ||
                        (aiState && aiState.coverSubstate === 'blind_fire')
                    ),
                    isReloading: Boolean(
                        s.isReloading ||
                        (aiState && aiState.isReloading) ||
                        (aiAgent && aiAgent.isReloading)
                    ),
                    activeGesture: s.activeGesture || (aiState && aiState.activeGesture) || (tacticalPose && tacticalPose.gesture) || 'none',
                    suppressionLevel: typeof s.suppressionLevel === 'number'
                        ? s.suppressionLevel
                        : ((aiState && typeof aiState.suppressionLevel === 'number') ? aiState.suppressionLevel : 0),
                    nvgDeployed: Boolean(
                        s.nvgDeployed ||
                        (aiState && aiState.nvgDeployed) ||
                        (locoState && locoState.nvgDeployed)
                    ),
                    hasTarget: hasTarget,
                    aimTarget: hasTarget ? resolvedAimTarget : null,
                    playerCtx: playerCtx || null
                });
            }

            ikMod.updateBatch(dt, contextsById);
            this._syncEnemyMatricesAfterIk(soldiers);
        }

        _syncMapForCurrentState(force) {
            const bldgMod = TacticalWarfare.MapBuildings;
            const terrainMod = TacticalWarfare.MapTerrainGround;
            const propsMod = TacticalWarfare.MapPropsCovers;
            if (!bldgMod && !terrainMod && !propsMod) return;

            const isRange = this._isFiringRangeMode();
            const rawMapId = GameState && typeof GameState.get === 'function'
                ? GameState.get('world.mapId', 'warzone_ruined_street')
                : 'warzone_ruined_street';
            const targetMapId = isRange ? 'firing_range' : (rawMapId || 'warzone_ruined_street');

            const mapChanged = this._lastSyncedMapId !== targetMapId;
            const terrainCur = getModuleMapId(terrainMod);
            const bldgCur = getModuleMapId(bldgMod);
            const propsCur = getModuleMapId(propsMod);

            const terrainMismatch = Boolean(terrainMod && terrainMod.initialized && (mapChanged || (terrainCur !== null && terrainCur !== targetMapId)));
            const bldgMismatch = Boolean(bldgMod && bldgMod.initialized && (mapChanged || (bldgCur !== null && bldgCur !== targetMapId)));
            const propsMismatch = Boolean(propsMod && propsMod.initialized && (mapChanged || (propsCur !== null && propsCur !== targetMapId)));

            if (force || terrainMismatch || bldgMismatch || propsMismatch) {
                if ((force || terrainMismatch) && terrainMod && terrainMod.initialized && typeof terrainMod.setMap === 'function') {
                    terrainMod.setMap(targetMapId);
                }
                if ((force || bldgMismatch) && bldgMod && bldgMod.initialized && typeof bldgMod.setMap === 'function') {
                    bldgMod.setMap(targetMapId);
                }
                if ((force || propsMismatch) && propsMod && propsMod.initialized && typeof propsMod.setMap === 'function') {
                    propsMod.setMap(targetMapId);
                }
                this._lastSyncedMapId = targetMapId;
                this._cachedCollisionBoxes = null;
            }
        }

        _getSelectedWeaponId(fallback) {
            const def = fallback || this._activeWeaponId || 'M4A1';
            if (!GameState || typeof GameState.get !== 'function') {
                return def;
            }
            return GameState.get('weapon.currentId', null)
                || GameState.get('weapons.activeId', null)
                || def;
        }

        _getCurrentPhase() {
            if (!GameState || typeof GameState.get !== 'function') {
                return 'lobby';
            }
            const rawPhase = GameState.get('phase', 'lobby');
            return typeof rawPhase === 'string' ? rawPhase.toLowerCase() : 'lobby';
        }

        _syncLobbyShowcaseAttachments(force) {
            const lobby3d = TacticalWarfare.UiLobby3d;
            if (!lobby3d || typeof lobby3d.setAttachments !== 'function') {
                return;
            }
            if (!GameState || typeof GameState.get !== 'function') {
                return;
            }

            const weaponId = this._getSelectedWeaponId(this._activeWeaponId || 'M4A1');
            const weaponCfg = typeof GameState.getWeaponAttachments === 'function'
                ? GameState.getWeaponAttachments(weaponId)
                : null;

            const optic = weaponCfg && weaponCfg.optic !== undefined
                ? weaponCfg.optic
                : GameState.get('gunsmith.optic', undefined);
            const laser = weaponCfg && weaponCfg.laser !== undefined
                ? weaponCfg.laser
                : GameState.get('gunsmith.laser', undefined);

            if (force || optic !== this._lastOpticId || laser !== this._lastLaserId) {
                this._lastOpticId = optic;
                this._lastLaserId = laser;
                const patch = {};
                if (optic !== undefined) patch.optic = optic;
                if (laser !== undefined) patch.laser = laser;
                if (Object.keys(patch).length > 0) {
                    lobby3d.setAttachments(patch);
                }
            }
        }

        _getInputController() {
            return TacticalWarfare.MultiTouchController || TacticalWarfare.InputController || TacticalWarfare.InputSystem || null;
        }

        _resolveSceneAndCamera() {
            const rendererCore = TacticalWarfare.RendererCore || null;
            const scene = (rendererCore && typeof rendererCore.getScene === 'function' ? rendererCore.getScene() : null)
                || (rendererCore && rendererCore.scene)
                || null;
            const camera = (rendererCore && typeof rendererCore.getCamera === 'function' ? rendererCore.getCamera() : null)
                || (rendererCore && rendererCore.camera)
                || null;
            const weaponCamera = (rendererCore && typeof rendererCore.getWeaponCamera === 'function' ? rendererCore.getWeaponCamera() : null)
                || (rendererCore && rendererCore.weaponCamera)
                || null;

            return {
                scene: scene,
                camera: camera,
                weaponCamera: weaponCamera
            };
        }

        _ensureHandsController(scene, camera, weaponCamera, forceReinit) {
            let handsCtrl = TacticalWarfare.FpHandsAnatomy || TacticalWarfare.fpHandsAnatomy || this._handsCtrl || null;

            if (!handsCtrl && typeof TacticalWarfare.createTacticalHandsController === 'function') {
                const fallbackView = this._resolveSceneAndCamera();
                const viewParent = weaponCamera || fallbackView.weaponCamera || camera || fallbackView.camera || scene || fallbackView.scene || null;
                handsCtrl = TacticalWarfare.createTacticalHandsController(viewParent, camera || fallbackView.camera);
                this._handsCtrl = handsCtrl;
                if (handsCtrl && !TacticalWarfare.FpHandsAnatomy) {
                    TacticalWarfare.FpHandsAnatomy = handsCtrl;
                }
            }

            if (handsCtrl && typeof handsCtrl.init === 'function') {
                const alreadyInitialized = Boolean(handsCtrl.initialized || this._handsInitialized);
                if (forceReinit || !alreadyInitialized) {
                    const fallbackView = this._resolveSceneAndCamera();
                    const resolved = {
                        scene: scene || fallbackView.scene,
                        camera: camera || fallbackView.camera,
                        weaponCamera: weaponCamera || fallbackView.weaponCamera
                    };
                    const viewParent = resolved.weaponCamera || resolved.camera || resolved.scene || null;
                    handsCtrl.init({
                        parentGroup: viewParent,
                        weaponCamera: resolved.weaponCamera,
                        camera: resolved.camera,
                        scene: resolved.scene
                    });
                    this._handsInitialized = true;
                }
            }

            return handsCtrl;
        }

        _setHandsVisible(visible) {
            const isVisible = Boolean(visible);
            const handsCtrl = TacticalWarfare.FpHandsAnatomy || TacticalWarfare.fpHandsAnatomy || this._handsCtrl || null;
            if (!handsCtrl) return;

            if (typeof handsCtrl.setVisible === 'function') {
                handsCtrl.setVisible(isVisible);
            }
            if (handsCtrl.dualArmRig && handsCtrl.dualArmRig.rigRootGroup) {
                handsCtrl.dualArmRig.rigRootGroup.visible = isVisible;
            }
            if (handsCtrl.rootGroup) {
                handsCtrl.rootGroup.visible = isVisible;
            }
        }

        _setGamePhase(nextPhase) {
            if (!GameState) return;
            if (typeof GameState.setPhase === 'function') {
                GameState.setPhase(nextPhase);
            } else if (typeof GameState.patch === 'function') {
                GameState.patch({ phase: nextPhase }, true);
            } else if (GameState.raw) {
                GameState.raw.phase = nextPhase;
            }
        }

        _syncPlayerMovementState(moveRes, isSprinting, bobArg, dt) {
            const stepDt = clamp(typeof dt === 'number' ? dt : 0.016, 0.0001, 0.1);
            const isProne = Boolean(moveRes && moveRes.isProne);
            const isDiving = Boolean(moveRes && moveRes.isDiving);
            const isCrouching = Boolean(moveRes && moveRes.isCrouching);
            const isSliding = Boolean(moveRes && moveRes.isSliding);

            let rawSpeed = 0;
            if (moveRes && typeof moveRes.speedRatio === 'number' && !Number.isNaN(moveRes.speedRatio)) {
                rawSpeed = clamp(moveRes.speedRatio, 0, 1.35);
            } else if (moveRes && moveRes.velocity && typeof moveRes.velocity.x === 'number' && typeof moveRes.velocity.z === 'number') {
                const horizSpeed = Math.hypot(moveRes.velocity.x, moveRes.velocity.z);
                rawSpeed = clamp(horizSpeed / (isSprinting ? 9.6 : 6.2), 0, 1.35);
            } else if (bobArg) {
                const bobMag = Math.hypot(bobArg.x || 0, bobArg.y || 0);
                if (bobMag > 0.00015) {
                    rawSpeed = clamp(bobMag * 28.0, 0.18, isSprinting ? 1.1 : 0.82);
                }
            }

            if (rawSpeed <= 0.02 && ((moveRes && moveRes.isMoving) || isSprinting || isDiving)) {
                rawSpeed = isDiving ? 1.15 : (isSprinting ? 1.05 : 0.68);
            }

            this._smoothSpeedRatio = lerp(this._smoothSpeedRatio, rawSpeed, clamp(1 - Math.exp(-5.5 * stepDt), 0, 1));
            const speedRatio = this._smoothSpeedRatio > 0.01 ? this._smoothSpeedRatio : 0;
            const isMoving = Boolean((moveRes && moveRes.isMoving) || speedRatio > 0.05 || isDiving);
            const sprintActive = Boolean(isSprinting && isMoving && !isProne && !isDiving);

            const freqHz = sprintActive ? 0.95 : (isProne ? 0.55 : 0.78);
            this._spearPhase += stepDt * freqHz * Math.PI * 2.0;
            const spearThrust = isMoving ? spearCycleWave(this._spearPhase) : 0;

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('player', {
                    speedRatio: speedRatio,
                    isMoving: isMoving,
                    isSprinting: sprintActive,
                    isCrouching: isCrouching,
                    isProne: isProne,
                    isSliding: isSliding,
                    isDiving: isDiving,
                    spearThrust: Number(spearThrust.toFixed(4))
                }, true);
            }

            return {
                speedRatio: speedRatio,
                isMoving: isMoving,
                isSprinting: sprintActive,
                isCrouching: isCrouching,
                isProne: isProne,
                isSliding: isSliding,
                isDiving: isDiving,
                spearThrust: spearThrust
            };
        }

        _getWeaponEntries() {
            const list = [];
            for (let i = 0; i < WEAPON_MODULES.length; i = i + 1) {
                const item = WEAPON_MODULES[i];
                const resolved = resolveNamespaceModule(item.keys);
                if (resolved && resolved.mod) {
                    list.push({ id: item.id, key: resolved.key, mod: resolved.mod });
                }
            }
            return list;
        }

        _applyActiveWeaponVisibility(weaponId, opts) {
            const targetId = weaponId || this._getSelectedWeaponId('M4A1');
            const cfg = opts || {};
            const fastDraw = Boolean(cfg.fastDraw);
            const inCombat = this._getCurrentPhase() === 'combat';

            this._activeWeaponId = targetId;
            this._isAiming = false;

            const inputCtrl = this._getInputController();
            if (inputCtrl && typeof inputCtrl.clearAdsToggle === 'function') {
                inputCtrl.clearAdsToggle();
            }

            if (TacticalWarfare.BallisticsRecoil) {
                TacticalWarfare.BallisticsRecoil.activeWeaponId = targetId;
            }

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('weapon', { currentId: targetId, isReloading: false, reloadProgress: 0 }, true);
                GameState.patch('weapons', { activeId: targetId, isAiming: false, fastDraw: fastDraw, isReloading: false, reloadProgress: 0 }, true);
                if (typeof GameState.getWeaponAttachments === 'function') {
                    const currentAtt = GameState.getWeaponAttachments(targetId);
                    GameState.patch('gunsmith', { optic: currentAtt.optic, laser: currentAtt.laser }, true);
                }
            }

            const handsCtrl = TacticalWarfare.FpHandsAnatomy || TacticalWarfare.fpHandsAnatomy || this._handsCtrl || null;
            if (handsCtrl && typeof handsCtrl.setActiveWeapon === 'function') {
                handsCtrl.setActiveWeapon(targetId);
            }

            const entries = this._getWeaponEntries();
            for (let i = 0; i < entries.length; i = i + 1) {
                const entry = entries[i];
                if (typeof entry.mod.setAiming === 'function') {
                    entry.mod.setAiming(false);
                }
                if (typeof entry.mod.setVisible === 'function') {
                    entry.mod.setVisible(inCombat && entry.id === targetId);
                }
                if (inCombat && entry.id === targetId && fastDraw && typeof entry.mod.triggerFastDraw === 'function') {
                    entry.mod.triggerFastDraw();
                }
            }

            if (TacticalWarfare.WeaponOpticsLaser) {
                if (typeof TacticalWarfare.WeaponOpticsLaser.setAiming === 'function') {
                    TacticalWarfare.WeaponOpticsLaser.setAiming(false);
                }
                if (typeof TacticalWarfare.WeaponOpticsLaser.setWeapon === 'function') {
                    TacticalWarfare.WeaponOpticsLaser.setWeapon(targetId);
                }
                if (TacticalWarfare.WeaponOpticsLaser._scopeOverlayEl) {
                    TacticalWarfare.WeaponOpticsLaser._scopeOverlayEl.style.display = 'none';
                }
            }

            if (!inCombat && TacticalWarfare.UiLobby3d && typeof TacticalWarfare.UiLobby3d.setShowcaseWeapon === 'function') {
                TacticalWarfare.UiLobby3d.setShowcaseWeapon(targetId);
                this._syncLobbyShowcaseAttachments(true);
            }
        }

        _checkWarzoneQuickSwitchToX16() {
            if (!GameState || typeof GameState.get !== 'function') return;
            const currentId = (TacticalWarfare.BallisticsRecoil && TacticalWarfare.BallisticsRecoil.activeWeaponId)
                || this._getSelectedWeaponId('M4A1');
            if (currentId === 'X16') return;

            const primaryAmmo = GameState.get('weapons.primaryAmmo', null)
                ?? GameState.get('weapons.mainAmmo', null)
                ?? GameState.get('weapons.rifleAmmo', null)
                ?? GameState.get('primaryAmmo', null);

            if (typeof primaryAmmo === 'number' && !Number.isNaN(primaryAmmo)) {
                const prev = this._lastPrimaryAmmo;
                this._lastPrimaryAmmo = primaryAmmo;
                if (typeof prev === 'number' && prev > 0 && primaryAmmo <= 0) {
                    this._applyActiveWeaponVisibility('X16', { fastDraw: true });
                    if (EventBus && Events.WEAPON_EQUIP) {
                        EventBus.emit(Events.WEAPON_EQUIP, {
                            weaponId: 'X16',
                            id: 'X16',
                            fastDraw: true,
                            reason: 'primary_empty'
                        });
                    }
                }
            }
        }

        _clearEventSubscriptions() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
        }

        init(options) {
            const opts = options || {};

            if (TacticalWarfare.RendererCore && typeof TacticalWarfare.RendererCore.init === 'function' && !TacticalWarfare.RendererCore.initialized) {
                TacticalWarfare.RendererCore.init(opts.renderer || opts);
            }

            const resolvedView = this._resolveSceneAndCamera();
            const scene = resolvedView.scene;
            const camera = resolvedView.camera;
            const weaponCamera = resolvedView.weaponCamera;
            const rendererCore = TacticalWarfare.RendererCore || null;
            const renderer = (rendererCore && typeof rendererCore.getRenderer === 'function' ? rendererCore.getRenderer() : null)
                || (rendererCore && rendererCore.renderer)
                || null;

            if (camera && typeof camera.fov === 'number' && this._baseFov === null) {
                this._baseFov = camera.fov;
            }

            if (scene && global.THREE && !this._grenadeGroup) {
                this._grenadeGroup = new global.THREE.Group();
                this._grenadeGroup.name = 'ThrownGrenadesGroup';
                scene.add(this._grenadeGroup);
            }

            if (TacticalWarfare.PbrMaterials && typeof TacticalWarfare.PbrMaterials.init === 'function' && !TacticalWarfare.PbrMaterials.initialized) {
                TacticalWarfare.PbrMaterials.init({ scene: scene });
            }

            if (TacticalWarfare.AtmosphereLighting && typeof TacticalWarfare.AtmosphereLighting.init === 'function' && !TacticalWarfare.AtmosphereLighting.initialized) {
                TacticalWarfare.AtmosphereLighting.init({ scene: scene });
            }

            if (TacticalWarfare.PhysicsCollision && typeof TacticalWarfare.PhysicsCollision.init === 'function' && !TacticalWarfare.PhysicsCollision.initialized) {
                TacticalWarfare.PhysicsCollision.init({ scene: scene });
            }

            if (TacticalWarfare.MapTerrainGround && typeof TacticalWarfare.MapTerrainGround.init === 'function' && !TacticalWarfare.MapTerrainGround.initialized) {
                TacticalWarfare.MapTerrainGround.init({ scene: scene });
            }

            if (TacticalWarfare.MapBuildings && typeof TacticalWarfare.MapBuildings.init === 'function' && !TacticalWarfare.MapBuildings.initialized) {
                TacticalWarfare.MapBuildings.init({
                    scene: scene,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: TacticalWarfare.MapTerrainGround
                });
            }

            if (TacticalWarfare.MapPropsCovers && typeof TacticalWarfare.MapPropsCovers.init === 'function' && !TacticalWarfare.MapPropsCovers.initialized) {
                TacticalWarfare.MapPropsCovers.init({
                    scene: scene,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: TacticalWarfare.MapTerrainGround
                });
            }

            if (TacticalWarfare.MapExplosivesPickups && typeof TacticalWarfare.MapExplosivesPickups.init === 'function' && !TacticalWarfare.MapExplosivesPickups.initialized) {
                TacticalWarfare.MapExplosivesPickups.init({
                    scene: scene,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: TacticalWarfare.MapTerrainGround
                });
            }

            const inputCtrl = this._getInputController();
            if (inputCtrl && typeof inputCtrl.init === 'function' && !inputCtrl.initialized) {
                inputCtrl.init(opts.input || {
                    pointerLockElement: TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getDomElement
                        ? TacticalWarfare.RendererCore.getDomElement()
                        : null
                });
            }

            if (TacticalWarfare.PlayerMovement && typeof TacticalWarfare.PlayerMovement.init === 'function' && !TacticalWarfare.PlayerMovement.initialized) {
                TacticalWarfare.PlayerMovement.init({
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: TacticalWarfare.MapTerrainGround,
                    inputSystem: inputCtrl,
                    camera: camera
                });
            }

            this._ensureHandsController(scene, camera, weaponCamera, false);

            if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil.init === 'function' && !TacticalWarfare.BallisticsRecoil.initialized) {
                TacticalWarfare.BallisticsRecoil.init({
                    scene: scene,
                    camera: camera,
                    inputSystem: inputCtrl,
                    physics: TacticalWarfare.PhysicsCollision,
                    propsCovers: TacticalWarfare.MapPropsCovers || TacticalWarfare.MapExplosivesPickups
                });
            }

            if (TacticalWarfare.WeaponController && typeof TacticalWarfare.WeaponController.init === 'function' && !TacticalWarfare.WeaponController.initialized) {
                TacticalWarfare.WeaponController.init({
                    camera: weaponCamera || camera,
                    ballistics: TacticalWarfare.BallisticsRecoil,
                    inputSystem: inputCtrl
                });
            }

            const initialActiveId = this._getSelectedWeaponId('M4A1');
            this._activeWeaponId = initialActiveId;
            const initialPhase = this._getCurrentPhase();
            const showFpWeapons = initialPhase === 'combat';

            const weaponEntries = this._getWeaponEntries();
            for (let i = 0; i < weaponEntries.length; i = i + 1) {
                const entry = weaponEntries[i];
                if (typeof entry.mod.init === 'function' && !entry.mod.initialized) {
                    entry.mod.init({
                        parentGroup: weaponCamera || camera,
                        scene: scene,
                        visible: showFpWeapons && entry.id === this._activeWeaponId
                    });
                } else if (typeof entry.mod.setVisible === 'function') {
                    entry.mod.setVisible(showFpWeapons && entry.id === this._activeWeaponId);
                }
            }

            if (TacticalWarfare.WeaponOpticsLaser && typeof TacticalWarfare.WeaponOpticsLaser.init === 'function') {
                if (!TacticalWarfare.WeaponOpticsLaser.initialized) {
                    TacticalWarfare.WeaponOpticsLaser.init({
                        rendererCore: rendererCore,
                        renderer: renderer,
                        worldScene: scene,
                        weaponParent: weaponCamera || camera,
                        camera: camera,
                        physics: TacticalWarfare.PhysicsCollision
                    });
                }
                TacticalWarfare.WeaponOpticsLaser.setWeapon(this._activeWeaponId);
            }

            const wM4 = (resolveNamespaceModule(['WeaponM4Urgi', 'WeaponM4A1', 'M4A1']) || {}).mod || null;
            const wMp5 = (resolveNamespaceModule(['WeaponSmgMp5', 'WeaponMp5', 'MP5']) || {}).mod || null;
            const wAx50 = (resolveNamespaceModule(['WeaponSniperAx50', 'WeaponAx50', 'AX50']) || {}).mod || null;
            const wX16 = (resolveNamespaceModule(['WeaponPistolX16', 'WeaponX16', 'X16']) || {}).mod || null;

            if (TacticalWarfare.FpReloadInspect && typeof TacticalWarfare.FpReloadInspect.init === 'function' && !TacticalWarfare.FpReloadInspect.initialized) {
                TacticalWarfare.FpReloadInspect.init({
                    weaponM4: wM4,
                    weaponMp5: wMp5,
                    weaponAx50: wAx50,
                    weaponX16: wX16
                });
            }

            if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.init === 'function' && !TacticalWarfare.VfxParticleEngine.initialized) {
                TacticalWarfare.VfxParticleEngine.init({ scene: scene });
            }

            if (TacticalWarfare.AudioProcedural && typeof TacticalWarfare.AudioProcedural.init === 'function' && !TacticalWarfare.AudioProcedural.initialized) {
                TacticalWarfare.AudioProcedural.init(opts.audio || {});
            }

            if (TacticalWarfare.AudioFoleyEnv && typeof TacticalWarfare.AudioFoleyEnv.init === 'function' && !TacticalWarfare.AudioFoleyEnv.initialized) {
                TacticalWarfare.AudioFoleyEnv.init({
                    audioCore: TacticalWarfare.AudioProcedural,
                    terrain: TacticalWarfare.MapTerrainGround
                });
            }

            if (TacticalWarfare.EnemySoldierMesh && typeof TacticalWarfare.EnemySoldierMesh.init === 'function' && !TacticalWarfare.EnemySoldierMesh.initialized) {
                TacticalWarfare.EnemySoldierMesh.init({ scene: scene });
            }

            if (TacticalWarfare.EnemyUpperLowerIK && typeof TacticalWarfare.EnemyUpperLowerIK.init === 'function' && !TacticalWarfare.EnemyUpperLowerIK.initialized) {
                TacticalWarfare.EnemyUpperLowerIK.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh
                });
            }

            if (TacticalWarfare.EnemyWarzoneLocomotion && typeof TacticalWarfare.EnemyWarzoneLocomotion.init === 'function' && !TacticalWarfare.EnemyWarzoneLocomotion.initialized) {
                TacticalWarfare.EnemyWarzoneLocomotion.init({
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: TacticalWarfare.MapTerrainGround,
                    soldierManager: TacticalWarfare.EnemySoldierMesh
                });
            }

            if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.init === 'function' && !TacticalWarfare.EnemyTacticalAI.initialized) {
                TacticalWarfare.EnemyTacticalAI.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh,
                    locomotion: TacticalWarfare.EnemyWarzoneLocomotion,
                    upperLowerIK: TacticalWarfare.EnemyUpperLowerIK,
                    physics: TacticalWarfare.PhysicsCollision,
                    mapPropsCovers: TacticalWarfare.MapPropsCovers,
                    mapBuildings: TacticalWarfare.MapBuildings,
                    terrain: TacticalWarfare.MapTerrainGround,
                    scene: scene
                });
            }

            if (TacticalWarfare.PhysicsCollision && typeof TacticalWarfare.PhysicsCollision.setProviders === 'function') {
                TacticalWarfare.PhysicsCollision.setProviders({
                    getEnemyHitboxes: () => {
                        if (this._isFiringRangeMode()) return [];
                        const out = [];
                        const meshMgr = TacticalWarfare.EnemySoldierMesh;
                        if (!meshMgr || typeof meshMgr.getAllSoldiers !== 'function') return out;
                        const soldiers = meshMgr.getAllSoldiers();
                        for (let i = 0; i < soldiers.length; i = i + 1) {
                            const s = soldiers[i];
                            if (!s || !s.alive) continue;
                            const vol = typeof s.getHitVolumes === 'function' ? s.getHitVolumes() : null;
                            const pos = vol && vol.position ? vol.position : s.position;
                            if (!pos) continue;
                            const lowStanceDrop = s.isCrouching ? -0.32 : -0.16;
                            const head = vol && vol.head
                                ? vol.head
                                : { x: pos.x, y: pos.y + 1.65 + lowStanceDrop, z: pos.z - 0.03, radius: 0.21 };
                            const torso = vol && vol.torso
                                ? vol.torso
                                : { minY: pos.y + 0.10, maxY: pos.y + 1.46 + lowStanceDrop, radius: 0.50 };
                            const r = Math.max(torso.radius || 0.50, 0.48);
                            out.push({
                                zone: 'head',
                                active: true,
                                enemy: s,
                                center: { x: head.x, y: head.y, z: head.z },
                                radius: Math.max(head.radius || 0.19, 0.21)
                            });
                            out.push({
                                zone: 'torso',
                                active: true,
                                shape: 'box',
                                enemy: s,
                                box: {
                                    minX: pos.x - r,
                                    maxX: pos.x + r,
                                    minY: torso.minY,
                                    maxY: torso.maxY,
                                    minZ: pos.z - r,
                                    maxZ: pos.z + r
                                }
                            });
                        }
                        return out;
                    },
                    getExplosives: () => {
                        const propMod = TacticalWarfare.MapPropsCovers;
                        if (propMod && typeof propMod.getActiveExplosives === 'function') {
                            return propMod.getActiveExplosives();
                        }
                        const out = [];
                        const expMod = TacticalWarfare.MapExplosivesPickups || TacticalWarfare.MapPropsCovers;
                        if (!expMod) return out;
                        let list = null;
                        if (typeof expMod.getBarrels === 'function') list = expMod.getBarrels();
                        else if (typeof expMod.getExplosives === 'function') list = expMod.getExplosives();
                        else if (Array.isArray(expMod.barrels)) list = expMod.barrels;
                        else if (Array.isArray(expMod.explosives)) list = expMod.explosives;
                        if (!Array.isArray(list)) return out;
                        for (let i = 0; i < list.length; i = i + 1) {
                            const b = list[i];
                            if (!b || b.exploded || b.destroyed) continue;
                            const pos = b.position || (b.mesh && b.mesh.position);
                            if (!pos) continue;
                            out.push({
                                id: b.id,
                                exploded: false,
                                position: { x: pos.x, y: pos.y || 1.5, z: pos.z },
                                hitRadius: b.hitRadius || b.radius || 0.52,
                                raw: b
                            });
                        }
                        return out;
                    }
                });
            }

            if (TacticalWarfare.RagdollPhysics && typeof TacticalWarfare.RagdollPhysics.init === 'function' && !TacticalWarfare.RagdollPhysics.initialized) {
                TacticalWarfare.RagdollPhysics.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh,
                    terrain: TacticalWarfare.MapTerrainGround,
                    physics: TacticalWarfare.PhysicsCollision
                });
            }

            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.init === 'function' && !TacticalWarfare.UiHudCustomizer.initialized) {
                TacticalWarfare.UiHudCustomizer.init(opts.hudCustom || {});
            }

            if (TacticalWarfare.UiSettingsModal && typeof TacticalWarfare.UiSettingsModal.init === 'function' && !TacticalWarfare.UiSettingsModal.initialized) {
                TacticalWarfare.UiSettingsModal.init(opts.settingsModal || {});
            }

            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.init === 'function' && !TacticalWarfare.UiCombatHud.initialized) {
                TacticalWarfare.UiCombatHud.init(opts.combatHud || {});
            }

            if (TacticalWarfare.UiKillfeedScore && typeof TacticalWarfare.UiKillfeedScore.init === 'function' && !TacticalWarfare.UiKillfeedScore.initialized) {
                TacticalWarfare.UiKillfeedScore.init(opts.killfeed || {});
            }

            if (TacticalWarfare.UiLobby3d && typeof TacticalWarfare.UiLobby3d.init === 'function' && !TacticalWarfare.UiLobby3d.initialized) {
                TacticalWarfare.UiLobby3d.init({
                    scene: scene,
                    camera: camera
                });
            }

            if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.init === 'function' && !TacticalWarfare.GameModeManager.initialized) {
                TacticalWarfare.GameModeManager.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh,
                    enemyAI: TacticalWarfare.EnemyTacticalAI,
                    terrain: TacticalWarfare.MapTerrainGround,
                    mode: opts.mode || 'wave_survival'
                });
            }

            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.applyElementLayouts === 'function') {
                TacticalWarfare.UiHudCustomizer.applyElementLayouts();
            }

            this._bindEvents();
            this.initialized = true;

            if (!showFpWeapons) {
                this._setHandsVisible(false);
                this._setLobby3dActive(true, this._activeWeaponId);
            } else {
                this._setLobby3dActive(false);
            }

            if (opts.autoStartLoop !== false) {
                this.startLoop();
            }

            if (opts.autoStartMatch) {
                this.startCombat();
            }

            return this;
        }

        _bindEvents() {
            this._clearEventSubscriptions();
            if (!EventBus || !Events) return;

            const seenFireEvents = new Set();
            const fireEvents = [
                Events.WEAPON_FIRE,
                Events.WEAPON_SHOOT,
                Events.FIRE_WEAPON,
                Events.BALLISTICS_FIRE,
                Events.SHOT_FIRED,
                Events.ENEMY_FIRE,
                Events.ENEMY_FIRED,
                'weapon:fire',
                'weapon:shoot',
                'fire:weapon',
                'enemy:fire',
                'enemy:fired'
            ].filter((evt) => {
                if (!evt || seenFireEvents.has(evt)) return false;
                seenFireEvents.add(evt);
                return true;
            });

            for (let i = 0; i < fireEvents.length; i = i + 1) {
                const evtName = fireEvents[i];
                this._unsubscribers.push(
                    EventBus.on(evtName, (payload) => {
                        const enemyId = payload && (
                            payload.enemyId ||
                            payload.soldierId ||
                            payload.shooterId ||
                            (payload.enemy && payload.enemy.id)
                        );
                        if (enemyId) {
                            if (TacticalWarfare.EnemyUpperLowerIK && typeof TacticalWarfare.EnemyUpperLowerIK.triggerEnemyFireKick === 'function') {
                                const kickIntensity = payload && typeof payload.intensity === 'number' ? payload.intensity : undefined;
                                TacticalWarfare.EnemyUpperLowerIK.triggerEnemyFireKick(enemyId, kickIntensity);
                            }
                            if (evtName === (Events.ENEMY_FIRED || 'enemy:fired') || evtName === 'enemy:fired') {
                                this._handleEnemyFiredBallistics(payload);
                            }
                        } else {
                            this._playerFiredThisFrame = true;
                            const optMod = TacticalWarfare.WeaponOpticsLaser;
                            if (optMod && typeof optMod._triggerFireRecoilPulse === 'function') {
                                const wId = (payload && (payload.weaponId || payload.id)) || this._activeWeaponId;
                                optMod._triggerFireRecoilPulse(wId === 'AX50' ? 1.35 : 0.75);
                            }
                        }
                    })
                );
            }

            const enemyNadeThrownEvt = Events.ENEMY_GRENADE_THROWN || 'enemy:grenade:thrown';
            this._unsubscribers.push(
                EventBus.on(enemyNadeThrownEvt, (payload) => {
                    if (!payload || !payload.id || !payload.origin) return;
                    this._upsertEnemyGrenadeVisual(payload.id, payload.type || 'frag', payload.origin);
                })
            );

            const enemyNadeUpdateEvt = Events.ENEMY_GRENADE_UPDATE || 'enemy:grenade:update';
            this._unsubscribers.push(
                EventBus.on(enemyNadeUpdateEvt, (payload) => {
                    if (!payload || !payload.id || !payload.position) return;
                    this._upsertEnemyGrenadeVisual(payload.id, payload.type || 'frag', payload.position);
                })
            );

            const enemyNadeDetonateEvt = Events.ENEMY_GRENADE_DETONATED || 'enemy:grenade:detonated';
            this._unsubscribers.push(
                EventBus.on(enemyNadeDetonateEvt, (payload) => {
                    if (!payload) return;
                    if (payload.id) {
                        this._removeEnemyGrenadeVisual(payload.id);
                    }
                    const pos = payload.position || null;
                    if (pos) {
                        if (payload.type === 'flash') {
                            if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.spawnExplosion === 'function') {
                                TacticalWarfare.VfxParticleEngine.spawnExplosion(pos, 2.2);
                            }
                        } else {
                            if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.spawnExplosion === 'function') {
                                TacticalWarfare.VfxParticleEngine.spawnExplosion(pos, 7.5);
                            } else if (EventBus && Events.EXPLOSION) {
                                EventBus.emit(Events.EXPLOSION, { position: pos, radius: 7.5 });
                            }
                            if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.triggerActionShake === 'function') {
                                TacticalWarfare.CameraRigShake.triggerActionShake('explosion', 0.65);
                            }
                        }
                    }
                })
            );

            const playerDamagedEvt = Events.PLAYER_DAMAGED || 'player:damaged';
            if (playerDamagedEvt && playerDamagedEvt !== Events.PLAYER_DAMAGE) {
                this._unsubscribers.push(
                    EventBus.on(playerDamagedEvt, (payload) => {
                        if (!payload || this._isFiringRangeMode()) return;
                        const dmg = Number.isFinite(payload.damage) ? payload.damage : (Number.isFinite(payload.amount) ? payload.amount : 0);
                        if (dmg <= 0) return;
                        if (Events.PLAYER_DAMAGE) {
                            EventBus.emit(Events.PLAYER_DAMAGE, {
                                damage: dmg,
                                amount: dmg,
                                sourceId: payload.sourceId,
                                weaponType: payload.weaponType,
                                origin: payload.origin,
                                sourcePos: payload.origin
                            });
                        } else if (TacticalWarfare.PlayerHealthArmor && typeof TacticalWarfare.PlayerHealthArmor.takeDamage === 'function') {
                            TacticalWarfare.PlayerHealthArmor.takeDamage(dmg, payload);
                        }
                    })
                );
            }

            const playerFlashEvents = [
                Events.PLAYER_FLASHBANGED,
                Events.PLAYER_FLASHED,
                'player:flashbanged'
            ].filter(Boolean);
            const seenFlashEvts = new Set();
            for (let i = 0; i < playerFlashEvents.length; i = i + 1) {
                const fEvt = playerFlashEvents[i];
                if (seenFlashEvts.has(fEvt)) continue;
                seenFlashEvts.add(fEvt);
                this._unsubscribers.push(
                    EventBus.on(fEvt, (payload) => {
                        if (this._isFiringRangeMode()) return;
                        const intensity = payload && typeof payload.intensity === 'number' ? payload.intensity : 0.85;
                        this._triggerPlayerFlashbangEffect(intensity);
                    })
                );
            }

            if (Events.ENEMY_HIT) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        const ikMod = TacticalWarfare.EnemyUpperLowerIK;
                        if (!ikMod || ikMod.initialized) return;
                        const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!id) return;
                        const side = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
                            ? clamp(payload.hitDir.x, -1.0, 1.0)
                            : 0.0;
                        if (typeof ikMod.triggerHitFlinch === 'function') {
                            const dmg = payload && typeof payload.damage === 'number' ? payload.damage : 25.0;
                            ikMod.triggerHitFlinch(id, clamp(dmg / 50.0, 0.2, 1.25), side);
                        } else if (typeof ikMod.triggerEnemyHitFlinch === 'function') {
                            ikMod.triggerEnemyHitFlinch(id, side);
                        }
                    })
                );
            }

            if (Events.GAME_OVER) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_OVER, () => {
                        if (this._isFiringRangeMode()) {
                            this._keepRangePlayerSafe();
                            return;
                        }
                        if (TacticalWarfare.UiKillfeedScore && typeof TacticalWarfare.UiKillfeedScore.showBanner === 'function') {
                            TacticalWarfare.UiKillfeedScore.showBanner('OPERATOR DOWN - MISSION FAILED', 4.0);
                        }
                    })
                );
            }

            if (Events.WEAPON_EQUIP) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_EQUIP, (payload) => {
                        const wId = payload && (payload.weaponId || payload.id);
                        if (wId) {
                            this._applyActiveWeaponVisibility(wId, { fastDraw: Boolean(payload && payload.fastDraw) });
                        }
                    })
                );
            }

            if (Events.GUNSMITH_ATTACHMENT_CHANGE) {
                this._unsubscribers.push(
                    EventBus.on(Events.GUNSMITH_ATTACHMENT_CHANGE, () => {
                        if (this._getCurrentPhase() === 'lobby') {
                            this._syncLobbyShowcaseAttachments(true);
                        }
                        if (TacticalWarfare.WeaponOpticsLaser && typeof TacticalWarfare.WeaponOpticsLaser.setWeapon === 'function') {
                            TacticalWarfare.WeaponOpticsLaser.setWeapon(this._activeWeaponId);
                        }
                    })
                );
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(
                    EventBus.on(Events.STATE_CHANGED, (payload) => {
                        if (!payload || typeof payload.path !== 'string') return;
                        if (payload.path.indexOf('gunsmith.') === 0) {
                            if (this._getCurrentPhase() === 'lobby') {
                                this._syncLobbyShowcaseAttachments(true);
                            }
                            if (TacticalWarfare.WeaponOpticsLaser && typeof TacticalWarfare.WeaponOpticsLaser.setWeapon === 'function') {
                                TacticalWarfare.WeaponOpticsLaser.setWeapon(this._activeWeaponId);
                            }
                        } else if (payload.path === 'weapon.currentId' || payload.path === 'weapons.activeId') {
                            if (payload.value && payload.value !== this._activeWeaponId) {
                                this._applyActiveWeaponVisibility(payload.value);
                            }
                        } else if (payload.path === 'world.mapId' || payload.path === 'match.isFiringRange') {
                            this._syncMapForCurrentState(true);
                            if (this._isFiringRangeMode()) {
                                this._keepRangePlayerSafe();
                            }
                        } else if (payload.path === 'phase') {
                            const nextPhase = typeof payload.value === 'string' ? payload.value.toLowerCase() : '';
                            if (nextPhase === 'combat') {
                                this._setLobby3dActive(false);
                            } else if (nextPhase === 'lobby') {
                                this._setLobby3dActive(true, this._getSelectedWeaponId('M4A1'));
                            }
                        } else if (payload.path.indexOf('hud') === 0 || payload.path.indexOf('ui.') === 0) {
                            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.applyElementLayouts === 'function') {
                                TacticalWarfare.UiHudCustomizer.applyElementLayouts();
                            }
                        }
                    })
                );
            }

            const inputActionEvt = Events.INPUT_ACTION || 'input:action';
            this._unsubscribers.push(
                EventBus.on(inputActionEvt, (payload) => {
                    if (!payload) return;
                    if (payload.action === 'grenade' && payload.value) {
                        this._throwGrenade();
                    }
                })
            );
        }

        _throwGrenade() {
            if (this.paused || this._grenadeCooldown > 0) return;
            const THREE = global.THREE;
            const resolvedView = this._resolveSceneAndCamera();
            const scene = resolvedView.scene;
            const camera = resolvedView.camera;

            if (!THREE || !scene) return;
            if (!this._grenadeGroup) {
                this._grenadeGroup = new THREE.Group();
                this._grenadeGroup.name = 'ThrownGrenadesGroup';
                scene.add(this._grenadeGroup);
            }

            const origin = new THREE.Vector3();
            const forward = new THREE.Vector3(0, 0, -1);

            if (camera) {
                camera.updateMatrixWorld(true);
                camera.getWorldPosition(origin);
                camera.getWorldDirection(forward);
            } else if (TacticalWarfare.PlayerMovement && TacticalWarfare.PlayerMovement.position) {
                const p = TacticalWarfare.PlayerMovement.position;
                origin.set(p.x || 0, (p.y || 0) + 1.5, p.z || 0);
            } else {
                origin.set(0, 1.5, 0);
            }

            forward.normalize();
            const spawnPos = origin.clone().addScaledVector(forward, 0.75);
            const velocity = forward.clone().multiplyScalar(16.5);
            velocity.y += 4.2;

            const geo = new THREE.SphereGeometry(0.085, 10, 10);
            const mat = new THREE.MeshStandardMaterial({
                color: 0x3b4d2b,
                roughness: 0.45,
                metalness: 0.55
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.copy(spawnPos);
            mesh.castShadow = true;
            this._grenadeGroup.add(mesh);

            const grenadeId = 'player_nade_' + (this._grenadeSeq++);
            this._grenadeCooldown = 1.2;
            this._activeGrenades.push({
                id: grenadeId,
                mesh: mesh,
                geo: geo,
                mat: mat,
                pos: spawnPos,
                vel: velocity,
                fuse: 1.8
            });

            const predictedLand = {
                x: spawnPos.x + velocity.x * 0.95,
                y: Math.max(0, spawnPos.y - 1.2),
                z: spawnPos.z + velocity.z * 0.95
            };
            const aiMod = TacticalWarfare.EnemyTacticalAI;
            if (aiMod) {
                if (typeof aiMod.notifyGrenadeThreat === 'function') {
                    aiMod.notifyGrenadeThreat(predictedLand, 7.5, 1.8, 'frag', 'player');
                }
                if (aiMod._ordnance && typeof aiMod._ordnance.registerIncomingThreat === 'function') {
                    aiMod._ordnance.registerIncomingThreat({
                        id: grenadeId,
                        type: 'frag',
                        source: 'player',
                        position: { x: spawnPos.x, y: spawnPos.y, z: spawnPos.z },
                        dangerRadius: 7.5,
                        fuseRemaining: 1.8
                    });
                }
            }
            if (EventBus) {
                const thrownEvt = Events.GRENADE_THROWN || Events.PLAYER_GRENADE || 'grenade:thrown';
                EventBus.emit(thrownEvt, {
                    id: grenadeId,
                    type: 'frag',
                    origin: { x: spawnPos.x, y: spawnPos.y, z: spawnPos.z },
                    targetPos: predictedLand,
                    radius: 7.5,
                    fuse: 1.8
                });
            }
        }

        _updateGrenades(dt) {
            if (this._grenadeCooldown > 0) {
                this._grenadeCooldown = Math.max(0, this._grenadeCooldown - dt);
            }
            if (!this._activeGrenades.length) return;

            const groundMod = TacticalWarfare.MapTerrainGround;
            const remaining = [];

            for (let i = 0; i < this._activeGrenades.length; i = i + 1) {
                const g = this._activeGrenades[i];
                g.fuse -= dt;
                g.vel.y -= 18.5 * dt;
                g.pos.x += g.vel.x * dt;
                g.pos.y += g.vel.y * dt;
                g.pos.z += g.vel.z * dt;

                const groundY = groundMod && typeof groundMod.getHeightAt === 'function'
                    ? groundMod.getHeightAt(g.pos.x, g.pos.z)
                    : 0;
                const floorY = (typeof groundY === 'number' ? groundY : 0) + 0.085;

                if (g.pos.y <= floorY) {
                    g.pos.y = floorY;
                    g.vel.y = Math.abs(g.vel.y) * 0.35;
                    g.vel.x *= 0.68;
                    g.vel.z *= 0.68;
                }

                if (g.mesh) {
                    g.mesh.position.copy(g.pos);
                    g.mesh.rotation.x += 8 * dt;
                    g.mesh.rotation.z += 6 * dt;
                }

                if (g.fuse <= 0) {
                    const aiMod = TacticalWarfare.EnemyTacticalAI;
                    if (g.id && aiMod && aiMod._ordnance && typeof aiMod._ordnance.removeIncomingThreat === 'function') {
                        aiMod._ordnance.removeIncomingThreat(g.id);
                    }
                    this._detonateGrenade(g.pos);
                    if (this._grenadeGroup && g.mesh) {
                        this._grenadeGroup.remove(g.mesh);
                    }
                    if (g.geo && typeof g.geo.dispose === 'function') g.geo.dispose();
                    if (g.mat && typeof g.mat.dispose === 'function') g.mat.dispose();
                } else {
                    const aiMod = TacticalWarfare.EnemyTacticalAI;
                    if (g.id && aiMod && aiMod._ordnance && typeof aiMod._ordnance.registerIncomingThreat === 'function') {
                        aiMod._ordnance.registerIncomingThreat({
                            id: g.id,
                            type: 'frag',
                            source: 'player',
                            position: { x: g.pos.x, y: g.pos.y, z: g.pos.z },
                            dangerRadius: 7.5,
                            fuseRemaining: g.fuse
                        });
                    }
                    remaining.push(g);
                }
            }

            this._activeGrenades = remaining;
        }

        _detonateGrenade(pos) {
            const blastRadius = 7.5;
            const maxDamage = 140;

            if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.spawnExplosion === 'function') {
                TacticalWarfare.VfxParticleEngine.spawnExplosion(pos, blastRadius);
            } else if (EventBus && Events.EXPLOSION) {
                EventBus.emit(Events.EXPLOSION, { position: pos, radius: blastRadius });
            }

            if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.triggerActionShake === 'function') {
                TacticalWarfare.CameraRigShake.triggerActionShake('explosion', 0.85);
            } else if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.addShake === 'function') {
                TacticalWarfare.CameraRigShake.addShake(0.45);
            }

            if (this._isFiringRangeMode()) return;

            const aiMod = TacticalWarfare.EnemyTacticalAI;
            if (aiMod && typeof aiMod.notifySound === 'function') {
                aiMod.notifySound(pos, 52.0, 'explosion');
            }

            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (meshMgr && typeof meshMgr.getAllSoldiers === 'function') {
                const soldiers = meshMgr.getAllSoldiers();
                for (let i = 0; i < soldiers.length; i = i + 1) {
                    const s = soldiers[i];
                    if (!s || !s.alive || !s.position) continue;
                    const dx = s.position.x - pos.x;
                    const dy = (s.position.y + 0.85) - pos.y;
                    const dz = s.position.z - pos.z;
                    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                    if (dist <= blastRadius) {
                        const falloff = Math.max(0.15, 1 - dist / blastRadius);
                        const dmg = Math.round(maxDamage * falloff);
                        const safeDist = Math.max(dist, 0.001);
                        if (EventBus && Events.ENEMY_HIT) {
                            EventBus.emit(Events.ENEMY_HIT, {
                                enemy: s,
                                enemyId: s.id,
                                damage: dmg,
                                isHeadshot: false,
                                hitDir: { x: dx / safeDist, y: dy / safeDist, z: dz / safeDist },
                                point: { x: s.position.x, y: s.position.y + 0.85, z: s.position.z },
                                distance: dist,
                                weaponId: 'GRENADE'
                            });
                        }
                    }
                }
            }

            const expMod = TacticalWarfare.MapExplosivesPickups || TacticalWarfare.MapPropsCovers;
            if (expMod && typeof expMod.damageBarrel === 'function') {
                let list = null;
                if (typeof expMod.getBarrels === 'function') list = expMod.getBarrels();
                else if (Array.isArray(expMod.barrels)) list = expMod.barrels;
                if (Array.isArray(list)) {
                    for (let i = 0; i < list.length; i = i + 1) {
                        const b = list[i];
                        if (!b || b.exploded || b.destroyed) continue;
                        const bPos = b.position || (b.mesh && b.mesh.position);
                        if (!bPos) continue;
                        const dx = bPos.x - pos.x;
                        const dy = bPos.y - pos.y;
                        const dz = bPos.z - pos.z;
                        if (Math.sqrt(dx * dx + dy * dy + dz * dz) <= blastRadius) {
                            expMod.damageBarrel(b, maxDamage);
                        }
                    }
                }
            }
        }

        _upsertEnemyGrenadeVisual(id, type, pos) {
            const THREE = global.THREE;
            if (!THREE || !pos) return;
            if (!this._grenadeGroup) {
                const resolvedView = this._resolveSceneAndCamera();
                if (!resolvedView.scene) return;
                this._grenadeGroup = new THREE.Group();
                this._grenadeGroup.name = 'ThrownGrenadesGroup';
                resolvedView.scene.add(this._grenadeGroup);
            }
            let entry = this._enemyGrenadeMeshes.get(id);
            if (!entry) {
                const geo = new THREE.SphereGeometry(0.08, 8, 8);
                const mat = new THREE.MeshStandardMaterial({
                    color: type === 'flash' ? 0xcfd6dc : 0x4b5320,
                    emissive: type === 'flash' ? 0x223344 : 0x220800,
                    emissiveIntensity: 0.45,
                    roughness: 0.4,
                    metalness: 0.6
                });
                const mesh = new THREE.Mesh(geo, mat);
                mesh.castShadow = true;
                this._grenadeGroup.add(mesh);
                entry = { mesh: mesh, geo: geo, mat: mat };
                this._enemyGrenadeMeshes.set(id, entry);
            }
            entry.mesh.position.set(pos.x, pos.y, pos.z);
        }

        _removeEnemyGrenadeVisual(id) {
            const entry = this._enemyGrenadeMeshes.get(id);
            if (!entry) return;
            if (this._grenadeGroup && entry.mesh) {
                this._grenadeGroup.remove(entry.mesh);
            }
            if (entry.geo && typeof entry.geo.dispose === 'function') entry.geo.dispose();
            if (entry.mat && typeof entry.mat.dispose === 'function') entry.mat.dispose();
            this._enemyGrenadeMeshes.delete(id);
        }

        _handleEnemyFiredBallistics(payload) {
            if (!payload || !payload.muzzlePos || !payload.direction) return;
            const muzzle = payload.muzzlePos;
            const dir = payload.direction;
            const targetPos = payload.targetPos || {
                x: muzzle.x + dir.x * 40,
                y: muzzle.y + dir.y * 40,
                z: muzzle.z + dir.z * 40
            };

            if (EventBus && Events.ENEMY_FIRE && Events.ENEMY_FIRE !== (Events.ENEMY_FIRED || 'enemy:fired')) {
                EventBus.emit(Events.ENEMY_FIRE, {
                    enemyId: payload.soldierId,
                    shooterId: payload.soldierId,
                    soldierId: payload.soldierId,
                    weaponId: payload.weaponType || 'M4A1',
                    origin: muzzle,
                    muzzlePos: muzzle,
                    direction: dir,
                    targetPos: targetPos,
                    damage: payload.damage,
                    isSuppressive: Boolean(payload.isSuppressive),
                    isBlindFire: Boolean(payload.isBlindFire)
                });
            }

            const vfx = TacticalWarfare.VfxParticleEngine;
            if (vfx) {
                if (typeof vfx.spawnMuzzleFlash === 'function') {
                    vfx.spawnMuzzleFlash(muzzle, dir);
                }
                if (typeof vfx.spawnBulletTracer === 'function') {
                    vfx.spawnBulletTracer(muzzle, targetPos);
                } else if (typeof vfx.spawnTracer === 'function') {
                    vfx.spawnTracer(muzzle, targetPos);
                }
            }

            if (this._isFiringRangeMode() || this._getCurrentPhase() !== 'combat') return;

            const playerAlive = GameState && typeof GameState.get === 'function'
                ? !Boolean(GameState.get('player.isDead', false)) && Boolean(GameState.get('player.alive', true))
                : true;
            if (!playerAlive) return;

            const playerMod = TacticalWarfare.PlayerMovement;
            const pPos = (playerMod && playerMod.position)
                || (GameState && typeof GameState.get === 'function' ? GameState.get('player.position', null) : null);
            if (!pPos || typeof pPos.x !== 'number' || typeof pPos.z !== 'number') return;

            const isProne = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('player.isProne', false));
            const isCrouching = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('player.isCrouching', false));
            const bodyBottomY = (pPos.y || 0) + 0.05;
            const bodyTopY = (pPos.y || 0) + (isProne ? 0.55 : (isCrouching ? 1.15 : 1.72));
            const centerY = (bodyBottomY + bodyTopY) * 0.5;
            const hitRadius = isProne ? 0.42 : 0.36;

            const dx = pPos.x - muzzle.x;
            const dy = centerY - muzzle.y;
            const dz = pPos.z - muzzle.z;
            const dirLen = Math.hypot(dir.x || 0, dir.y || 0, dir.z || 0) || 1;
            const ndx = (dir.x || 0) / dirLen;
            const ndy = (dir.y || 0) / dirLen;
            const ndz = (dir.z || 0) / dirLen;

            const proj = dx * ndx + dy * ndy + dz * ndz;
            if (proj <= 0.3 || proj > 85.0) return;

            const closestX = muzzle.x + ndx * proj;
            const closestY = muzzle.y + ndy * proj;
            const closestZ = muzzle.z + ndz * proj;
            const perpXZ = Math.hypot(pPos.x - closestX, pPos.z - closestZ);
            const withinY = closestY >= bodyBottomY - 0.12 && closestY <= bodyTopY + 0.12;

            if (perpXZ <= hitRadius && withinY) {
                const aiMod = TacticalWarfare.EnemyTacticalAI;
                const envAdapter = aiMod && aiMod._envAdapter ? aiMod._envAdapter : null;
                const blockedByCover = envAdapter && typeof envAdapter.hasLineOfSight === 'function'
                    ? !envAdapter.hasLineOfSight(muzzle, { x: pPos.x, y: centerY, z: pPos.z })
                    : false;
                if (blockedByCover) return;

                const dmg = Math.max(4, Math.round(typeof payload.damage === 'number' ? payload.damage : 14));
                if (EventBus && Events.PLAYER_DAMAGE) {
                    EventBus.emit(Events.PLAYER_DAMAGE, {
                        damage: dmg,
                        amount: dmg,
                        sourceId: payload.soldierId,
                        weaponId: payload.weaponType || 'M4A1',
                        sourcePos: muzzle,
                        origin: muzzle,
                        targetPos: { x: closestX, y: closestY, z: closestZ }
                    });
                } else if (TacticalWarfare.PlayerHealthArmor && typeof TacticalWarfare.PlayerHealthArmor.takeDamage === 'function') {
                    TacticalWarfare.PlayerHealthArmor.takeDamage(dmg, {
                        sourceId: payload.soldierId,
                        origin: muzzle
                    });
                }
            }
        }

        _triggerPlayerFlashbangEffect(intensity) {
            const clamped = clamp(typeof intensity === 'number' ? intensity : 0.85, 0.15, 1.0);
            this._flashbangAlpha = Math.max(this._flashbangAlpha, clamped);
            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.triggerFlashbang === 'function') {
                TacticalWarfare.UiCombatHud.triggerFlashbang(clamped);
                return;
            }
            if (typeof global.document === 'undefined' || !global.document.body) return;
            if (!this._flashbangOverlayEl) {
                const el = global.document.createElement('div');
                el.style.position = 'fixed';
                el.style.inset = '0';
                el.style.background = '#ffffff';
                el.style.pointerEvents = 'none';
                el.style.zIndex = '9998';
                el.style.opacity = '0';
                global.document.body.appendChild(el);
                this._flashbangOverlayEl = el;
            }
            this._flashbangOverlayEl.style.opacity = String(this._flashbangAlpha.toFixed(3));
        }

        _updateFlashbangOverlay(dt) {
            if (this._flashbangAlpha <= 0) return;
            this._flashbangAlpha = Math.max(0, this._flashbangAlpha - dt * 0.42);
            if (this._flashbangOverlayEl) {
                this._flashbangOverlayEl.style.opacity = String(this._flashbangAlpha.toFixed(3));
            }
        }

        _clearGrenades() {
            for (let i = 0; i < this._activeGrenades.length; i = i + 1) {
                const g = this._activeGrenades[i];
                if (this._grenadeGroup && g.mesh) {
                    this._grenadeGroup.remove(g.mesh);
                }
                if (g.geo && typeof g.geo.dispose === 'function') g.geo.dispose();
                if (g.mat && typeof g.mat.dispose === 'function') g.mat.dispose();
            }
            this._activeGrenades = [];
            this._grenadeCooldown = 0;

            if (this._enemyGrenadeMeshes && this._enemyGrenadeMeshes.size > 0) {
                this._enemyGrenadeMeshes.forEach((entry) => {
                    if (this._grenadeGroup && entry.mesh) {
                        this._grenadeGroup.remove(entry.mesh);
                    }
                    if (entry.geo && typeof entry.geo.dispose === 'function') entry.geo.dispose();
                    if (entry.mat && typeof entry.mat.dispose === 'function') entry.mat.dispose();
                });
                this._enemyGrenadeMeshes.clear();
            }
            this._flashbangAlpha = 0;
            if (this._flashbangOverlayEl) {
                this._flashbangOverlayEl.style.opacity = '0';
            }
        }

        startCombat(waveNumber, opts) {
            const cfg = opts || {};
            const isFiringRange = Boolean(cfg.isFiringRange);
            const mapId = cfg.mapId
                || (isFiringRange ? 'firing_range' : (GameState && typeof GameState.get === 'function' ? GameState.get('world.mapId', 'warzone_ruined_street') : 'warzone_ruined_street'));

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('world', { mapId: mapId }, true);
                GameState.patch('match', { isFiringRange: isFiringRange }, true);
            }

            this._syncMapForCurrentState(true);
            this._setGamePhase('combat');
            this._setLobby3dActive(false);
            this.paused = false;
            this._clearGrenades();

            if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil._resetRuntimeFlags === 'function') {
                TacticalWarfare.BallisticsRecoil._resetRuntimeFlags();
            }

            const inputCtrl = this._getInputController();
            if (inputCtrl) {
                if (typeof inputCtrl.setEnabled === 'function') {
                    inputCtrl.setEnabled(true);
                } else {
                    inputCtrl.enabled = true;
                }
                if (typeof inputCtrl.setTouchUIVisible === 'function') {
                    inputCtrl.setTouchUIVisible(true);
                }
            }

            const resolvedView = this._resolveSceneAndCamera();
            this._ensureHandsController(resolvedView.scene, resolvedView.camera, resolvedView.weaponCamera, false);
            this._setHandsVisible(true);

            const activeId = (TacticalWarfare.BallisticsRecoil && TacticalWarfare.BallisticsRecoil.activeWeaponId)
                || this._getSelectedWeaponId('M4A1');
            this._applyActiveWeaponVisibility(activeId);

            if (TacticalWarfare.PlayerMovement && typeof TacticalWarfare.PlayerMovement.resetToSpawn === 'function') {
                TacticalWarfare.PlayerMovement.resetToSpawn();
            }

            if (TacticalWarfare.EnemySoldierMesh && typeof TacticalWarfare.EnemySoldierMesh.init === 'function' && !TacticalWarfare.EnemySoldierMesh.initialized) {
                TacticalWarfare.EnemySoldierMesh.init({ scene: resolvedView.scene });
            }

            if (TacticalWarfare.EnemyUpperLowerIK && typeof TacticalWarfare.EnemyUpperLowerIK.init === 'function' && !TacticalWarfare.EnemyUpperLowerIK.initialized) {
                TacticalWarfare.EnemyUpperLowerIK.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh
                });
            }

            if (TacticalWarfare.EnemyTacticalAI) {
                if (!TacticalWarfare.EnemyTacticalAI.upperLowerIK && TacticalWarfare.EnemyUpperLowerIK) {
                    TacticalWarfare.EnemyTacticalAI.upperLowerIK = TacticalWarfare.EnemyUpperLowerIK;
                }
                if (TacticalWarfare.EnemyTacticalAI._ikBridge && typeof TacticalWarfare.EnemyTacticalAI._ikBridge.setUpperLowerIK === 'function' && TacticalWarfare.EnemyUpperLowerIK) {
                    TacticalWarfare.EnemyTacticalAI._ikBridge.setUpperLowerIK(TacticalWarfare.EnemyUpperLowerIK);
                }
                if (typeof TacticalWarfare.EnemyTacticalAI._refreshEnvironmentCache === 'function') {
                    TacticalWarfare.EnemyTacticalAI._refreshEnvironmentCache();
                }
            }

            if (isFiringRange) {
                this._keepRangePlayerSafe();
                clearSoldierManager(TacticalWarfare.EnemySoldierMesh);
                clearEnemyIKStates();
                this._legBaselineBySoldier.clear();
                if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.clearAgents === 'function') {
                    TacticalWarfare.EnemyTacticalAI.clearAgents();
                }
            } else if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.startMatch === 'function') {
                clearEnemyIKStates();
                this._legBaselineBySoldier.clear();
                TacticalWarfare.GameModeManager.startMatch(waveNumber || 1);
            }

            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.setVisible === 'function') {
                TacticalWarfare.UiCombatHud.setVisible(true);
            }

            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.applyElementLayouts === 'function') {
                TacticalWarfare.UiHudCustomizer.applyElementLayouts();
            }
        }

        returnToLobby() {
            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.setUiEditMode === 'function') {
                TacticalWarfare.UiCombatHud.setUiEditMode(false);
            } else if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.setEditMode === 'function') {
                TacticalWarfare.UiHudCustomizer.setEditMode(false);
            }

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('match', { isFiringRange: false }, true);
                GameState.patch('weapons', { isAiming: false, isReloading: false, reloadProgress: 0 }, true);
                GameState.patch('weapon', { isReloading: false, reloadProgress: 0 }, true);
            }
            this._isAiming = false;
            this._setGamePhase('lobby');
            this._clearGrenades();
            this._setHandsVisible(false);

            clearSoldierManager(TacticalWarfare.EnemySoldierMesh);
            clearEnemyIKStates();
            this._legBaselineBySoldier.clear();
            if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.clearAgents === 'function') {
                TacticalWarfare.EnemyTacticalAI.clearAgents();
            }

            const entries = this._getWeaponEntries();
            for (let i = 0; i < entries.length; i = i + 1) {
                const entry = entries[i];
                if (typeof entry.mod.setAiming === 'function') {
                    entry.mod.setAiming(false);
                }
                if (typeof entry.mod.setVisible === 'function') {
                    entry.mod.setVisible(false);
                }
            }

            if (TacticalWarfare.WeaponOpticsLaser) {
                if (typeof TacticalWarfare.WeaponOpticsLaser.setAiming === 'function') {
                    TacticalWarfare.WeaponOpticsLaser.setAiming(false);
                }
                if (typeof TacticalWarfare.WeaponOpticsLaser.setWeapon === 'function') {
                    TacticalWarfare.WeaponOpticsLaser.setWeapon(this._activeWeaponId);
                }
                if (TacticalWarfare.WeaponOpticsLaser._scopeOverlayEl) {
                    TacticalWarfare.WeaponOpticsLaser._scopeOverlayEl.style.display = 'none';
                }
            }

            const resolvedView = this._resolveSceneAndCamera();
            if (resolvedView.camera && typeof resolvedView.camera.fov === 'number' && this._baseFov !== null) {
                resolvedView.camera.fov = this._baseFov;
                if (typeof resolvedView.camera.updateProjectionMatrix === 'function') {
                    resolvedView.camera.updateProjectionMatrix();
                }
            }

            const inputCtrl = this._getInputController();
            if (inputCtrl) {
                if (typeof inputCtrl.clearAdsToggle === 'function') {
                    inputCtrl.clearAdsToggle();
                }
                if (typeof inputCtrl.setEnabled === 'function') {
                    inputCtrl.setEnabled(false);
                } else {
                    inputCtrl.enabled = false;
                }
                if (typeof inputCtrl.setTouchUIVisible === 'function') {
                    inputCtrl.setTouchUIVisible(false);
                }
            }

            if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.resetMatch === 'function') {
                TacticalWarfare.GameModeManager.resetMatch('lobby', true);
            }
            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.setVisible === 'function') {
                TacticalWarfare.UiCombatHud.setVisible(false);
            }
            this._setLobby3dActive(true, this._getSelectedWeaponId('M4A1'));
        }

        startLoop() {
            if (this.running) return;
            this.running = true;
            this.paused = false;
            this._lastTimeMs = typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
                ? global.performance.now()
                : Date.now();

            const tick = (nowMs) => {
                if (!this.running) return;
                this._rafId = global.requestAnimationFrame(tick);

                try {
                    const currentMs = typeof nowMs === 'number' && !Number.isNaN(nowMs)
                        ? nowMs
                        : (typeof global.performance !== 'undefined' && typeof global.performance.now === 'function'
                            ? global.performance.now()
                            : Date.now());
                    const rawDt = (currentMs - this._lastTimeMs) * 0.001;
                    this._lastTimeMs = currentMs;
                    const dt = clamp(rawDt > 0 ? rawDt : 0.016, 0.0001, 0.1);

                    if (!this.paused) {
                        this.step(dt);
                    }
                } catch (err) {
                    if (global.console && typeof global.console.error === 'function') {
                        global.console.error('[MainBootstrap] loop error:', err);
                    }
                }
            };

            this._rafId = global.requestAnimationFrame(tick);
        }

        stopLoop() {
            this.running = false;
            if (this._rafId !== null && typeof global.cancelAnimationFrame === 'function') {
                global.cancelAnimationFrame(this._rafId);
            }
            this._rafId = null;
        }

        setPaused(paused) {
            this.paused = Boolean(paused);
        }

        step(deltaTime) {
            if (this._inStep) return;
            this._inStep = true;

            try {
                const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
                const phase = this._getCurrentPhase();
                const isFiringRange = this._isFiringRangeMode();

                const isLobbyActive = phase === 'lobby' &&
                    !isFiringRange &&
                    TacticalWarfare.UiLobby3d &&
                    typeof TacticalWarfare.UiLobby3d.isActive === 'function' &&
                    TacticalWarfare.UiLobby3d.isActive();

                if (isLobbyActive) {
                    this._setHandsVisible(false);
                    const selectedId = this._getSelectedWeaponId('M4A1');
                    if (selectedId !== this._activeWeaponId) {
                        this._activeWeaponId = selectedId;
                        if (typeof TacticalWarfare.UiLobby3d.setShowcaseWeapon === 'function') {
                            TacticalWarfare.UiLobby3d.setShowcaseWeapon(selectedId);
                        }
                    }
                    this._syncLobbyShowcaseAttachments(false);
                    TacticalWarfare.UiLobby3d.update(dt);
                } else {
                    this._setLobby3dActive(false);
                    this._syncMapForCurrentState(false);
                    const inputCtrl = this._getInputController();

                    if (phase === 'combat' && inputCtrl && typeof inputCtrl.consumeActionPress === 'function' && inputCtrl.consumeActionPress('grenade')) {
                        this._throwGrenade();
                    }

                    if (isFiringRange) {
                        this._keepRangePlayerSafe();
                    } else {
                        this._checkWarzoneQuickSwitchToX16();
                    }

                    let isAiming = Boolean(GameState && typeof GameState.get === 'function' && GameState.get('weapons.isAiming', false));
                    if (inputCtrl && typeof inputCtrl.isActionActive === 'function') {
                        isAiming = Boolean(inputCtrl.isActionActive('ads'));
                    } else if (inputCtrl && inputCtrl.actions && typeof inputCtrl.actions.ads === 'boolean') {
                        isAiming = inputCtrl.actions.ads;
                    }
                    this._isAiming = isAiming;

                    if (GameState && typeof GameState.patch === 'function') {
                        GameState.patch('weapons', { isAiming: isAiming }, true);
                    }

                    const currentWeaponId = (TacticalWarfare.BallisticsRecoil && TacticalWarfare.BallisticsRecoil.activeWeaponId)
                        || this._getSelectedWeaponId(this._activeWeaponId || 'M4A1');
                    if (currentWeaponId !== this._activeWeaponId) {
                        this._applyActiveWeaponVisibility(currentWeaponId);
                    }

                    const moveRes = TacticalWarfare.PlayerMovement && typeof TacticalWarfare.PlayerMovement.update === 'function'
                        ? TacticalWarfare.PlayerMovement.update(dt)
                        : null;

                    if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.syncMovementActionShakes === 'function') {
                        TacticalWarfare.CameraRigShake.syncMovementActionShakes(moveRes);
                    }

                    const opticsMod = TacticalWarfare.WeaponOpticsLaser || null;
                    const opticsHandlesFov = Boolean(opticsMod && opticsMod.initialized && typeof opticsMod.update === 'function');
                    const sniperScopeZoomActive = isSniperScopeActive(opticsMod, currentWeaponId, isAiming);

                    const resolvedView = this._resolveSceneAndCamera();
                    const camera = resolvedView.camera;
                    if (camera && typeof camera.fov === 'number' && !opticsHandlesFov && !sniperScopeZoomActive) {
                        if (this._baseFov === null) {
                            this._baseFov = camera.fov;
                        }
                        const targetFov = isAiming ? this._baseFov * 0.72 : this._baseFov;
                        const nextFov = lerp(camera.fov, targetFov, 1 - Math.exp(-16 * dt));
                        if (Math.abs(nextFov - camera.fov) > 0.01) {
                            camera.fov = nextFov;
                            if (typeof camera.updateProjectionMatrix === 'function') {
                                camera.updateProjectionMatrix();
                            }
                        }
                    }

                    if (TacticalWarfare.FpReloadInspect && typeof TacticalWarfare.FpReloadInspect.update === 'function') {
                        TacticalWarfare.FpReloadInspect.update(dt);
                    }

                    const inspectReloading = Boolean(
                        TacticalWarfare.FpReloadInspect &&
                        (TacticalWarfare.FpReloadInspect.isReloading || TacticalWarfare.FpReloadInspect.active)
                    );
                    const stateReloading = Boolean(
                        GameState && typeof GameState.get === 'function' && (GameState.get('weapons.isReloading', false) || GameState.get('isReloading', false))
                    );
                    const isReloading = Boolean(inspectReloading || stateReloading);

                    if (GameState && typeof GameState.patch === 'function') {
                        const patchObj = { isReloading: isReloading };
                        if (inspectReloading && typeof TacticalWarfare.FpReloadInspect.progress === 'number') {
                            patchObj.reloadProgress = clamp(TacticalWarfare.FpReloadInspect.progress, 0, 1);
                        } else if (!isReloading) {
                            patchObj.reloadProgress = 0;
                        }
                        GameState.patch('weapons', patchObj, true);
                    }

                    const rawSprint = Boolean(
                        (inputCtrl && typeof inputCtrl.isActionActive === 'function' && inputCtrl.isActionActive('sprint')) ||
                        (moveRes && moveRes.isSprinting)
                    );

                    const bobArg = moveRes && moveRes.bobOffset ? moveRes.bobOffset : null;
                    const syncedMove = this._syncPlayerMovementState(moveRes, rawSprint, bobArg, dt);

                    if (TacticalWarfare.WeaponController && typeof TacticalWarfare.WeaponController.update === 'function') {
                        TacticalWarfare.WeaponController.update(dt, moveRes);
                    }

                    const weaponEntries = this._getWeaponEntries();
                    for (let i = 0; i < weaponEntries.length; i = i + 1) {
                        const entry = weaponEntries[i];
                        if (typeof entry.mod.setAiming === 'function') {
                            entry.mod.setAiming(isAiming);
                        }
                        if (typeof entry.mod.setSprinting === 'function') {
                            entry.mod.setSprinting(syncedMove.isSprinting);
                        }
                        if (typeof entry.mod.setReloading === 'function') {
                            entry.mod.setReloading(isReloading);
                        }
                        if (entry.id === currentWeaponId && typeof entry.mod.update === 'function') {
                            entry.mod.update(dt, bobArg);
                            if (entry.mod.rootGroup && typeof entry.mod.rootGroup.updateMatrixWorld === 'function') {
                                entry.mod.rootGroup.updateMatrixWorld(true);
                            }
                        }
                    }

                    if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil.update === 'function') {
                        const isMoving = Boolean(syncedMove.speedRatio > 0.08);
                        TacticalWarfare.BallisticsRecoil.update(dt, isAiming, isMoving);
                    }

                    if (opticsMod && typeof opticsMod.update === 'function') {
                        const eyePos = (moveRes && moveRes.eyePosition)
                            || (camera && camera.position)
                            || { x: 0, y: 1.68, z: 0 };
                        let viewDir = { x: 0, y: 0, z: -1 };
                        if (camera && typeof camera.getWorldDirection === 'function' && global.THREE) {
                            const tmpDir = new global.THREE.Vector3();
                            camera.getWorldDirection(tmpDir);
                            viewDir = { x: tmpDir.x, y: tmpDir.y, z: tmpDir.z };
                        }
                        if (typeof opticsMod.setWeapon === 'function' && opticsMod.activeWeaponId !== currentWeaponId) {
                            opticsMod.setWeapon(currentWeaponId);
                        }
                        if (typeof opticsMod.setAiming === 'function') {
                            opticsMod.setAiming(isAiming);
                        }
                        opticsMod.update(dt, eyePos, viewDir);
                    }

                    const handsCtrl = this._ensureHandsController(resolvedView.scene, camera, resolvedView.weaponCamera, false);
                    if (handsCtrl) {
                        this._setHandsVisible(true);
                        if (typeof handsCtrl.setActiveWeapon === 'function') {
                            handsCtrl.setActiveWeapon(currentWeaponId);
                        }
                        const handsCtx = {
                            parentGroup: resolvedView.weaponCamera || camera || resolvedView.scene,
                            weaponCamera: resolvedView.weaponCamera,
                            bobOffset: bobArg,
                            speedRatio: syncedMove.speedRatio,
                            spearThrust: syncedMove.spearThrust,
                            isAiming: isAiming,
                            isSprinting: syncedMove.isSprinting,
                            isCrouching: syncedMove.isCrouching,
                            isProne: syncedMove.isProne,
                            isSliding: syncedMove.isSliding,
                            isDiving: syncedMove.isDiving,
                            isReloading: isReloading,
                            weaponId: currentWeaponId
                        };
                        if (typeof handsCtrl.update === 'function') {
                            handsCtrl.update(dt, handsCtx);
                        } else if (typeof TacticalWarfare.updateTacticalHandsController === 'function') {
                            TacticalWarfare.updateTacticalHandsController(dt, handsCtx, camera);
                        }
                    }

                    this._updateGrenades(dt);
                    this._updateFlashbangOverlay(dt);

                    const playerAlive = GameState && typeof GameState.get === 'function'
                        ? !Boolean(GameState.get('player.isDead', false)) && Boolean(GameState.get('player.alive', true))
                        : true;

                    let playerYaw = 0;
                    if (camera && camera.rotation && typeof camera.rotation.y === 'number') {
                        playerYaw = camera.rotation.y;
                    } else if (TacticalWarfare.PlayerMovement && typeof TacticalWarfare.PlayerMovement.yaw === 'number') {
                        playerYaw = TacticalWarfare.PlayerMovement.yaw;
                    }

                    const lightLevel = (TacticalWarfare.AtmosphereLighting && typeof TacticalWarfare.AtmosphereLighting.getAmbientFactor === 'function')
                        ? TacticalWarfare.AtmosphereLighting.getAmbientFactor()
                        : 1.0;

                    const playerCtx = {
                        position: moveRes ? moveRes.position : { x: 0, y: 0, z: 10 },
                        eyePosition: moveRes ? moveRes.eyePosition : { x: 0, y: 1.68, z: 10 },
                        velocity: moveRes && moveRes.velocity ? moveRes.velocity : null,
                        yaw: playerYaw,
                        isCrouching: syncedMove.isCrouching,
                        isProne: syncedMove.isProne,
                        isSprinting: syncedMove.isSprinting,
                        isSliding: syncedMove.isSliding,
                        isDiving: syncedMove.isDiving,
                        lightLevel: lightLevel,
                        isFiring: this._playerFiredThisFrame,
                        alive: playerAlive
                    };
                    this._playerFiredThisFrame = false;

                    if (!isFiringRange) {
                        this._updateEnemySimulation(dt, playerCtx, moveRes);

                        if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.update === 'function') {
                            TacticalWarfare.GameModeManager.update(dt);
                        }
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

                if (TacticalWarfare.AtmosphereLighting && typeof TacticalWarfare.AtmosphereLighting.update === 'function') {
                    TacticalWarfare.AtmosphereLighting.update(dt);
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
            } finally {
                this._inStep = false;
            }
        }

        dispose() {
            this.stopLoop();
            this._clearGrenades();
            if (this._flashbangOverlayEl && this._flashbangOverlayEl.parentNode) {
                this._flashbangOverlayEl.parentNode.removeChild(this._flashbangOverlayEl);
            }
            this._flashbangOverlayEl = null;
            if (typeof TacticalWarfare.disposeTacticalHandsController === 'function') {
                TacticalWarfare.disposeTacticalHandsController();
            }
            this._handsCtrl = null;
            this._handsInitialized = false;
            this._lastSyncedMapId = null;
            this._cachedCollisionBoxes = null;
            this._inStep = false;
            this._clearEventSubscriptions();
            this.initialized = false;
        }
    }

    const mainBootstrapInstance = new MainBootstrap();

    const moduleExport = {
        MainBootstrapClass: MainBootstrap,
        instance: mainBootstrapInstance
    };

    TacticalWarfare.MainBootstrap = mainBootstrapInstance;
    TacticalWarfare.registerModule('37_main_bootstrap', moduleExport);
})(window);

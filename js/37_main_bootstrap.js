/**
 * ============================================================================
 * 37_main_bootstrap.js
 * 主啟動引導與全系統幀循環協調器（Main Bootstrap & Runtime Coordinator）
 * ============================================================================
 * 職責：
 * 1. 依序初始化渲染核心、07 程序化 PBR 材質工廠、光影霧效、物理碰撞、09 地形與 10 工程級都市戰場建築系統
 * 2. 完整保留靶場（firing_range）獨立模式與經典街道（warzone_ruined_street_legacy），預設支援 2000×2000 20×20 街區七大都市分區戰場
 * 3. 對接 09 高度圖與 10 七大都市分區（蒼穹通訊塔與環形金融中心、摩天商業金融區、高密度商住混合區、現代科技園區退台公寓、臨海自動化貨櫃港口、都市高架橋立體交通網、市政中心廣場與防爆隔離外牆）及西側地下混凝土隧道與豎井網
 * 4. 提供全圖七大都市分區（含高空連廊、高架橋面、龍門吊狙擊高台與地下掩體隧道）隨機敵軍點位採樣與 AABB 避障驗證，協調 AI、IK 與主循環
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

    // 與 09_map_terrain_ground.js 及 10_map_buildings.js 完全對齊的 2000×2000 固定座標系常數
    const DEFAULT_WARZONE_MAP_ID = 'warzone_industrial_2000';
    const PROCEDURAL_BATTLEFIELD_MAP_ID = 'procedural_industrial_battlefield';
    const LEGACY_WARZONE_MAP_ID = 'warzone_ruined_street_legacy';
    const WARZONE_WORLD_SIZE = 2000;
    const WARZONE_HALF_SIZE = WARZONE_WORLD_SIZE * 0.5;
    const WORLD_MIN_Y = -40;
    const WORLD_MAX_Y = 240;

    // 與 27_enemy_upper_lower_ik.js UPPER_LOWER_IK_CONFIG 及 30_enemy_tactical_ai.js 完全對齊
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

    function isMainBattlefieldMapId(mapId) {
        return mapId === DEFAULT_WARZONE_MAP_ID
            || mapId === PROCEDURAL_BATTLEFIELD_MAP_ID
            || mapId === 'warzone_ruined_street';
    }

    function resolveIkConfig() {
        const ikMod = TacticalWarfare.EnemyUpperLowerIK;
        if (ikMod && (ikMod.UPPER_LOWER_IK_CONFIG || ikMod.IK_CONFIG)) {
            return ikMod.UPPER_LOWER_IK_CONFIG || ikMod.IK_CONFIG;
        }
        const regMod = (typeof TacticalWarfare.getModule === 'function'
            ? TacticalWarfare.getModule('27_enemy_upper_lower_ik')
            : (TacticalWarfare.modules && TacticalWarfare.modules['27_enemy_upper_lower_ik'])) || null;
        return (regMod && (regMod.UPPER_LOWER_IK_CONFIG || regMod.IK_CONFIG)) || null;
    }

    function classifyCrabFromSpeeds(isMoving, forwardSpeed, rightSpeed, forcedStrafing) {
        if (!isMoving) return false;
        if (forcedStrafing === true) return true;
        const cfg = resolveIkConfig();
        const minLat = cfg && typeof cfg.crabMinLateralSpeed === 'number'
            ? cfg.crabMinLateralSpeed
            : DEFAULT_CRAB_MIN_LATERAL_SPEED;
        const explicitMinLat = cfg && typeof cfg.crabExplicitStrafeMinLateralSpeed === 'number'
            ? cfg.crabExplicitStrafeMinLateralSpeed
            : DEFAULT_CRAB_EXPLICIT_STRAFE_MIN_LATERAL_SPEED;
        const latRatio = cfg && typeof cfg.crabLateralToForwardRatio === 'number'
            ? cfg.crabLateralToForwardRatio
            : DEFAULT_CRAB_LATERAL_TO_FORWARD_RATIO;

        const absFwd = Math.abs(forwardSpeed || 0);
        const absRight = Math.abs(rightSpeed || 0);
        const threshold = forcedStrafing === true ? explicitMinLat : minLat;
        return absRight > threshold && absRight >= absFwd * latRatio;
    }

    function resolveEnemyFallbackMoveSpeed(isCrouching, explicitRun, explicitWalk) {
        if (isCrouching) return 2.15;
        if (explicitRun === true) return 4.85;
        if (explicitWalk === true) return 1.85;
        const cfg = resolveIkConfig();
        const runStart = cfg && typeof cfg.walkToRunStartSpeed === 'number'
            ? cfg.walkToRunStartSpeed
            : DEFAULT_WALK_TO_RUN_START_SPEED;
        const runEnd = cfg && typeof cfg.walkToRunEndSpeed === 'number'
            ? cfg.walkToRunEndSpeed
            : DEFAULT_WALK_TO_RUN_END_SPEED;
        return Math.min(2.15, Math.max(1.85, (runStart + runEnd) * 0.38));
    }

    function syncCompactEnemyGaitAfterStep(soldiers, baselineMap) {
        if (!Array.isArray(soldiers) || soldiers.length === 0) return;

        for (let i = 0; i < soldiers.length; i = i + 1) {
            const s = soldiers[i];
            if (!s) continue;

            const id = s.id || ('enemy_' + i);
            const base = baselineMap.get(id);
            if (!base) continue;

            const curSpeed = typeof s.moveSpeed === 'number' ? s.moveSpeed : 0;
            const curForward = typeof s.forwardSpeed === 'number' ? s.forwardSpeed : 0;
            const curRight = typeof s.rightSpeed === 'number' ? s.rightSpeed : 0;
            const curMoving = Boolean(s.isMoving || curSpeed > 0.08);
            const curCrab = classifyCrabFromSpeeds(curMoving, curForward, curRight, Boolean(s.isStrafing));
            s.isCrabWalking = curCrab;

            if (s.gaitState && typeof s.gaitState === 'object') {
                s.gaitState.isCrabWalking = curCrab;
                s.gaitState.isStrafing = curCrab || Boolean(s.isStrafing);
            }

            if (s.ikState && typeof s.ikState === 'object') {
                s.ikState.isCrabWalking = curCrab;
                s.ikState.isStrafing = curCrab || Boolean(s.isStrafing);
                const maxDiff = Math.max(
                    Math.abs((s.ikState.leftThighPitch || 0) - base.leftThighPitch),
                    Math.abs((s.ikState.rightThighPitch || 0) - base.rightThighPitch),
                    Math.abs((s.ikState.leftKneePitch || 0) - base.leftKneePitch),
                    Math.abs((s.ikState.rightKneePitch || 0) - base.rightKneePitch)
                );

                if (maxDiff < 1e-4) {
                    const phase = s.ikState.gaitPhase || 0;
                    const waveL = spearCycleWave(phase);
                    const waveR = spearCycleWave(phase + Math.PI);
                    const ampScale = curMoving ? clamp(curSpeed / 3.8, 0.35, 1.0) : 0;
                    const thighAmp = (curCrab ? 0.58 : 0.72) * ampScale;
                    const kneeAmp = (curCrab ? 0.68 : 0.85) * ampScale;

                    s.ikState.leftThighPitch = (waveL - 0.5) * 2.0 * thighAmp;
                    s.ikState.rightThighPitch = (waveR - 0.5) * 2.0 * thighAmp;
                    s.ikState.leftKneePitch = Math.max(0, waveL) * kneeAmp;
                    s.ikState.rightKneePitch = Math.max(0, waveR) * kneeAmp;
                }
            }
        }
    }

    function resolveNamespaceModule(keys) {
        if (!Array.isArray(keys)) return null;
        for (let i = 0; i < keys.length; i = i + 1) {
            const k = keys[i];
            if (TacticalWarfare[k]) return TacticalWarfare[k];
            if (TacticalWarfare.modules && TacticalWarfare.modules[k]) return TacticalWarfare.modules[k];
            if (typeof TacticalWarfare.getModule === 'function') {
                const mod = TacticalWarfare.getModule(k);
                if (mod) return mod;
            }
        }
        return null;
    }

    function isSniperScopeActive(opticsMod, weaponId, isAiming) {
        if (!isAiming || weaponId !== 'AX50') return false;
        if (!opticsMod) return true;
        if (typeof opticsMod.isScopeOverlayActive === 'function') {
            return Boolean(opticsMod.isScopeOverlayActive());
        }
        if (typeof opticsMod.isScopedIn === 'function') {
            return Boolean(opticsMod.isScopedIn());
        }
        return true;
    }

    function clearSoldierManager(meshMgr) {
        if (!meshMgr) return;
        if (typeof meshMgr.clearAll === 'function') {
            meshMgr.clearAll();
        } else if (typeof meshMgr.clear === 'function') {
            meshMgr.clear();
        } else if (Array.isArray(meshMgr.soldiers)) {
            meshMgr.soldiers.length = 0;
        }
    }

    function clearEnemyIKStates() {
        const ikMod = TacticalWarfare.EnemyUpperLowerIK;
        if (!ikMod) return;
        if (typeof ikMod.clearAll === 'function') {
            ikMod.clearAll();
        } else if (typeof ikMod.reset === 'function') {
            ikMod.reset();
        }
    }

    class MainBootstrap {
        constructor() {
            this.initialized = false;
            this.running = false;
            this.paused = false;

            this._rafId = null;
            this._lastTimeMs = 0;
            this._elapsedTime = 0;
            this._frameCount = 0;
            this._unsubscribers = [];

            this._activeWeaponId = 'M4A1';
            this._lastAmmoCount = null;
            this._handsController = null;
            this._handsVisible = false;

            this._grenades = [];
            this._grenadeCounter = 0;
            this._flashbangOverlayEl = null;
            this._flashbangState = {
                active: false,
                remaining: 0,
                duration: 0,
                intensity: 0
            };

            this._legBaselineBySoldier = new Map();
            this._lastEnemySyncTime = 0;
        }

        _getPbrTextureFactory() {
            if (TacticalWarfare.PBRTextureFactory) {
                return TacticalWarfare.PBRTextureFactory;
            }
            if (TacticalWarfare.PbrMaterials) {
                return TacticalWarfare.PbrMaterials;
            }
            const regMod = (typeof TacticalWarfare.getModule === 'function'
                ? TacticalWarfare.getModule('07_pbr_texture_factory')
                : (TacticalWarfare.modules && TacticalWarfare.modules['07_pbr_texture_factory'])) || null;
            return (regMod && (regMod.instance || regMod)) || null;
        }

        _getPbrContextPayload(explicitFactory) {
            const pbrFactory = explicitFactory || this._getPbrTextureFactory();
            const regMod = (typeof TacticalWarfare.getModule === 'function'
                ? TacticalWarfare.getModule('07_pbr_texture_factory')
                : (TacticalWarfare.modules && TacticalWarfare.modules['07_pbr_texture_factory'])) || null;
            const bldgMod = TacticalWarfare.MapBuildings || null;
            const terrainMod = TacticalWarfare.MapTerrainGround || null;

            const architectConstraints = (pbrFactory && typeof pbrFactory.getArchitectConstraints === 'function')
                ? pbrFactory.getArchitectConstraints()
                : ((regMod && regMod.ARCHITECT_CONSTRAINTS)
                    || (bldgMod && bldgMod.ARCHITECT_CONSTRAINTS)
                    || (terrainMod && terrainMod.ARCHITECT_CONSTRAINTS)
                    || null);
            const zonePalettes = (pbrFactory && pbrFactory.ZONE_PBR_PALETTES)
                || (regMod && regMod.ZONE_PBR_PALETTES)
                || null;
            const districtTypes = (bldgMod && bldgMod.DISTRICT_TYPES)
                || (terrainMod && terrainMod.DISTRICT_TYPES)
                || null;
            const landmarkSpecs = (bldgMod && bldgMod.LANDMARK_SPECS)
                || (terrainMod && terrainMod.LANDMARK_SPECS)
                || null;
            const battlefieldBounds = (bldgMod && bldgMod.BATTLEFIELD_BOUNDS)
                || (terrainMod && terrainMod.BATTLEFIELD_BOUNDS)
                || null;
            const westTunnelSpec = (bldgMod && bldgMod.WEST_TUNNEL_SPEC)
                || (terrainMod && terrainMod.WEST_TUNNEL_LAYOUT)
                || null;

            return {
                pbrFactory: pbrFactory,
                textureFactory: pbrFactory,
                architectConstraints: architectConstraints,
                zonePalettes: zonePalettes,
                districtTypes: districtTypes,
                landmarkSpecs: landmarkSpecs,
                battlefieldBounds: battlefieldBounds,
                westTunnelSpec: westTunnelSpec
            };
        }

        /**
         * 統一地圖 ID 正規化（完整保留 firing_range 與 legacy 街道，預設對齊 2000×2000 戰場）
         */
        _normalizeMapId(rawMapId) {
            if (this._isFiringRangeMode() || rawMapId === 'firing_range') {
                return 'firing_range';
            }
            if (rawMapId === LEGACY_WARZONE_MAP_ID) {
                return LEGACY_WARZONE_MAP_ID;
            }
            if (!rawMapId || isMainBattlefieldMapId(rawMapId)) {
                return DEFAULT_WARZONE_MAP_ID;
            }
            return String(rawMapId);
        }

        _isSameMapGroup(currentId, targetId) {
            if (currentId === targetId) return true;
            return isMainBattlefieldMapId(currentId) && isMainBattlefieldMapId(targetId);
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
                    health: 100,
                    maxHealth: 100,
                    armor: 100,
                    maxArmor: 100,
                    isDowned: false,
                    isDead: false
                }, true);
            } else if (typeof GameState.set === 'function') {
                GameState.set('player.health', 100, true);
                GameState.set('player.armor', 100, true);
                GameState.set('player.isDowned', false, true);
                GameState.set('player.isDead', false, true);
            }
        }

        _triggerFlashbangBlindEffect(intensity, duration) {
            const dur = clamp(typeof duration === 'number' ? duration : 3.2, 0.4, 8.0);
            const alpha = clamp(typeof intensity === 'number' ? intensity : 1.0, 0.2, 1.0);
            this._flashbangState.active = true;
            this._flashbangState.duration = dur;
            this._flashbangState.remaining = Math.max(this._flashbangState.remaining, dur);
            this._flashbangState.intensity = Math.max(this._flashbangState.intensity, alpha);

            if (typeof document !== 'undefined' && document.body) {
                if (!this._flashbangOverlayEl) {
                    const el = document.createElement('div');
                    el.id = 'tw-flashbang-blind-overlay';
                    el.style.cssText = [
                        'position:fixed',
                        'inset:0',
                        'background:#ffffff',
                        'pointer-events:none',
                        'z-index:9998',
                        'opacity:0',
                        'transition:opacity 0.06s linear'
                    ].join(';');
                    document.body.appendChild(el);
                    this._flashbangOverlayEl = el;
                }
                this._flashbangOverlayEl.style.opacity = String(alpha);
            }
        }

        _updateFlashbangBlindEffect(dt) {
            if (!this._flashbangState.active) return;
            this._flashbangState.remaining -= dt;
            if (this._flashbangState.remaining <= 0) {
                this._clearFlashbangBlindEffect();
                return;
            }
            const ratio = clamp(this._flashbangState.remaining / Math.max(0.01, this._flashbangState.duration), 0, 1);
            const eased = Math.pow(ratio, 0.65) * this._flashbangState.intensity;
            if (this._flashbangOverlayEl) {
                this._flashbangOverlayEl.style.opacity = eased.toFixed(3);
            }
        }

        _clearFlashbangBlindEffect() {
            this._flashbangState.active = false;
            this._flashbangState.remaining = 0;
            this._flashbangState.intensity = 0;
            if (this._flashbangOverlayEl) {
                this._flashbangOverlayEl.style.opacity = '0';
            }
        }

        _resolveEntityPos(entity) {
            if (!entity) return null;
            if (entity.position && typeof entity.position.x === 'number') {
                return entity.position;
            }
            if (entity.pos && typeof entity.pos.x === 'number') {
                return entity.pos;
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
            if (entity.moveVelocity && typeof entity.moveVelocity.x === 'number') {
                return entity.moveVelocity;
            }
            return null;
        }

        _isEntityInTunnel(x, y, z) {
            const groundMod = TacticalWarfare.MapTerrainGround;
            if (groundMod) {
                if (typeof groundMod.isInsideTunnel === 'function' && groundMod.isInsideTunnel(x, y, z)) {
                    return true;
                }
                const wt = groundMod.WEST_TUNNEL_LAYOUT;
                const tCfg = groundMod.TERRAIN_CONFIG;
                if (wt && typeof y === 'number') {
                    const floorY = tCfg && typeof tCfg.tunnelFloorY === 'number' ? tCfg.tunnelFloorY : -5.6;
                    const ceilY = tCfg && typeof tCfg.tunnelCeilingY === 'number' ? tCfg.tunnelCeilingY : -1.2;
                    const halfW = tCfg && typeof tCfg.tunnelInnerHalfWidth === 'number' ? tCfg.tunnelInnerHalfWidth + 1.2 : 5.0;
                    if (y >= floorY - 0.6 && y <= ceilY + 0.8) {
                        const minX = typeof wt.transverseMinX === 'number' ? wt.transverseMinX : -970.0;
                        const maxX = typeof wt.transverseMaxX === 'number' ? wt.transverseMaxX : -730.0;
                        const zLines = Array.isArray(wt.transverseZ) ? wt.transverseZ : [-450.0, 0.0, 450.0];
                        if (x >= minX - 18.0 && x <= maxX + 18.0) {
                            for (let i = 0; i < zLines.length; i = i + 1) {
                                if (Math.abs(z - zLines[i]) <= halfW) {
                                    return true;
                                }
                            }
                        }
                        const spineX = typeof wt.spineX === 'number' ? wt.spineX : -850.0;
                        const spineMinZ = typeof wt.spineMinZ === 'number' ? wt.spineMinZ : -480.0;
                        const spineMaxZ = typeof wt.spineMaxZ === 'number' ? wt.spineMaxZ : 480.0;
                        if (Math.abs(x - spineX) <= halfW && z >= spineMinZ && z <= spineMaxZ) {
                            return true;
                        }
                    }
                }
            }

            // 對接 10_map_buildings.js WestHillHeightmap 與 WEST_TUNNEL_SPEC（3 條東西向隧道 ＋ 1 條南北主幹隧道及斜坡入口）
            const bldgMod = TacticalWarfare.MapBuildings;
            const wh = bldgMod && bldgMod.westHeightmap;
            const ts = bldgMod && bldgMod.WEST_TUNNEL_SPEC;
            if ((wh || ts) && typeof y === 'number') {
                const floorY = wh && typeof wh.tunnelFloorY === 'number'
                    ? wh.tunnelFloorY
                    : (ts && typeof ts.floorY === 'number' ? ts.floorY : -5.6);
                const ceilY = wh && typeof wh.tunnelCeilingY === 'number'
                    ? wh.tunnelCeilingY
                    : (ts && typeof ts.ceilingY === 'number' ? ts.ceilingY : -1.2);
                if (y >= floorY - 0.6 && y <= ceilY + 0.8) {
                    if (wh && typeof wh.evaluateTunnel === 'function') {
                        const evalInfo = wh.evaluateTunnel(x, z);
                        if (evalInfo && (evalInfo.kind === 'shaft' || evalInfo.kind === 'portal')) {
                            return true;
                        }
                    }
                    const halfW = ts && typeof ts.innerHalfWidth === 'number' ? ts.innerHalfWidth + 1.2 : 5.0;
                    const rampLen = ts && typeof ts.rampLength === 'number' ? ts.rampLength : 18.0;
                    const minX = ts && typeof ts.transverseMinX === 'number' ? ts.transverseMinX : -970.0;
                    const maxX = ts && typeof ts.transverseMaxX === 'number' ? ts.transverseMaxX : -730.0;
                    const zLines = ts && Array.isArray(ts.transverseZ) ? ts.transverseZ : [-450.0, 0.0, 450.0];
                    if (x >= minX - rampLen && x <= maxX + rampLen) {
                        for (let i = 0; i < zLines.length; i = i + 1) {
                            if (Math.abs(z - zLines[i]) <= halfW) {
                                return true;
                            }
                        }
                    }
                    const spineX = ts && typeof ts.spineX === 'number' ? ts.spineX : -850.0;
                    const spineMinZ = ts && typeof ts.spineMinZ === 'number' ? ts.spineMinZ : -480.0;
                    const spineMaxZ = ts && typeof ts.spineMaxZ === 'number' ? ts.spineMaxZ : 480.0;
                    if (Math.abs(x - spineX) <= halfW && z >= spineMinZ - rampLen && z <= spineMaxZ + rampLen) {
                        return true;
                    }
                }
            }

            return false;
        }

        /**
         * 多層立體高度查詢（對接 09_map_terrain_ground.js 與 10_map_buildings.js）：
         * 1. 優先向 09_map_terrain_ground.js 查詢地表高度圖與西側地下混凝土隧道／斜坡入口高度
         * 2. 向 10_map_buildings.js 查詢 WestHillHeightmap 丘陵、貨櫃頂、退台式建築樓層、都市高架橋面（10.8m）、空中連廊（54/108/151.2m）、龍門吊狙擊高台與樓梯斜坡
         */
        _resolveWalkableGroundY(x, currentY, z) {
            const groundMod = TacticalWarfare.MapTerrainGround;
            const bldgMod = TacticalWarfare.MapBuildings;
            let terrainY = 0;
            let hasTerrainSample = false;
            let inTunnel = this._isEntityInTunnel(x, currentY, z);

            if (groundMod) {
                if (typeof groundMod.isInsideTunnel === 'function' && groundMod.isInsideTunnel(x, currentY, z)) {
                    inTunnel = true;
                }
                if (typeof groundMod.getSurfaceHeightAt === 'function') {
                    const sH = groundMod.getSurfaceHeightAt(x, currentY, z);
                    if (typeof sH === 'number' && !Number.isNaN(sH)) {
                        terrainY = clamp(sH, WORLD_MIN_Y, WORLD_MAX_Y);
                        hasTerrainSample = true;
                    }
                } else if (typeof groundMod.getHeightAt === 'function') {
                    const h = groundMod.getHeightAt(x, z);
                    if (typeof h === 'number' && !Number.isNaN(h)) {
                        terrainY = clamp(h, WORLD_MIN_Y, WORLD_MAX_Y);
                        hasTerrainSample = true;
                    }
                }
            }

            // 地下隧道與斜坡壕溝直接採用地下地板高度，不被上方山脊或建築樓板覆蓋
            if (inTunnel || (hasTerrainSample && terrainY < -0.15)) {
                if (inTunnel && (!hasTerrainSample || terrainY >= -0.15)) {
                    const wh = bldgMod && bldgMod.westHeightmap;
                    if (wh && typeof wh.evaluateTunnel === 'function') {
                        const tInfo = wh.evaluateTunnel(x, z);
                        if (tInfo && typeof tInfo.floorY === 'number') {
                            return clamp(tInfo.floorY, WORLD_MIN_Y, WORLD_MAX_Y);
                        }
                    }
                    const whFloor = wh && typeof wh.tunnelFloorY === 'number'
                        ? wh.tunnelFloorY
                        : ((bldgMod && bldgMod.WEST_TUNNEL_SPEC && typeof bldgMod.WEST_TUNNEL_SPEC.floorY === 'number')
                            ? bldgMod.WEST_TUNNEL_SPEC.floorY
                            : -5.6);
                    return clamp(whFloor, WORLD_MIN_Y, WORLD_MAX_Y);
                }
                return terrainY;
            }

            if (bldgMod) {
                // 10_map_buildings.js 最新多層可行走表面查詢（涵蓋 WestHillHeightmap、貨櫃頂、退台式建築樓層、都市高架橋、空中連廊、龍門吊、樓梯斜坡）
                if (typeof bldgMod.getWalkableSurfaceHeightAt === 'function') {
                    const surfH = bldgMod.getWalkableSurfaceHeightAt(x, z, currentY);
                    if (typeof surfH === 'number' && !Number.isNaN(surfH)) {
                        const baseCombined = hasTerrainSample ? Math.max(terrainY, surfH) : surfH;
                        return clamp(baseCombined, WORLD_MIN_Y, WORLD_MAX_Y);
                    }
                }

                // 向後相容備援介面
                let bH = null;
                if (typeof bldgMod.getWalkableHeightAt === 'function') {
                    bH = bldgMod.getWalkableHeightAt(x, currentY, z);
                } else if (typeof bldgMod.getFloorHeightAt === 'function') {
                    bH = bldgMod.getFloorHeightAt(x, currentY, z);
                } else if (typeof bldgMod.getHeightAt === 'function') {
                    bH = bldgMod.getHeightAt(x, z);
                }
                if (typeof bH === 'number' && !Number.isNaN(bH)) {
                    const combined = hasTerrainSample ? Math.max(terrainY, bH) : bH;
                    return clamp(combined, WORLD_MIN_Y, WORLD_MAX_Y);
                }
            }

            return terrainY;
        }

        /**
         * 純 JS 世界射線檢測（結合 PhysicsCollision 與 10_map_buildings.js 2D 空間雜湊網格射線檢測）
         */
        raycastWorld(origin, direction, maxDistance) {
            if (!origin || !direction) return null;
            const phys = TacticalWarfare.PhysicsCollision;
            const defaultMaxDist = (phys && phys.PHYSICS_CONFIG && typeof phys.PHYSICS_CONFIG.maxRayDistance === 'number')
                ? phys.PHYSICS_CONFIG.maxRayDistance
                : 1200;
            const maxDist = maxDistance > 0 ? maxDistance : defaultMaxDist;
            let bestHit = null;

            if (phys && typeof phys.raycastCombat === 'function') {
                const pHit = phys.raycastCombat(origin, direction, {
                    maxDistance: maxDist,
                    checkEnemies: false,
                    checkExplosives: false,
                    checkWorld: true
                });
                if (pHit && typeof pHit.distance === 'number' && pHit.distance < maxDist) {
                    bestHit = Object.assign({ hit: true }, pHit);
                }
            } else if (phys && typeof phys.raycast === 'function') {
                const pHit = phys.raycast(origin, direction, maxDist);
                if (pHit && pHit.hit && typeof pHit.distance === 'number' && pHit.distance < maxDist) {
                    bestHit = pHit;
                }
            }

            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod && typeof bldgMod.raycast === 'function') {
                const limitDist = bestHit ? bestHit.distance : maxDist;
                const bHit = bldgMod.raycast(origin, direction, limitDist);
                if (bHit && bHit.hit && typeof bHit.distance === 'number' && (!bestHit || bHit.distance < bestHit.distance)) {
                    bestHit = bHit;
                }
            }

            return bestHit;
        }

        _syncEnemyMeshPosition(soldier, pos) {
            if (!soldier || !pos) return;
            const nextX = pos.x;
            const nextY = typeof pos.y === 'number' && !Number.isNaN(pos.y)
                ? pos.y
                : this._resolveWalkableGroundY(nextX, 0, pos.z);
            const nextZ = pos.z;

            if (soldier.position && soldier.position !== pos) {
                soldier.position.x = nextX;
                soldier.position.y = nextY;
                soldier.position.z = nextZ;
            }
            if (soldier.pos && soldier.pos !== pos) {
                soldier.pos.x = nextX;
                soldier.pos.y = nextY;
                soldier.pos.z = nextZ;
            }
            if (typeof soldier.x === 'number') soldier.x = nextX;
            if (typeof soldier.y === 'number') soldier.y = nextY;
            if (typeof soldier.z === 'number') soldier.z = nextZ;

            if (soldier.rootGroup && soldier.rootGroup.position) {
                soldier.rootGroup.position.set(nextX, nextY, nextZ);
            }
            if (soldier.mesh && soldier.mesh.position) {
                soldier.mesh.position.set(nextX, nextY, nextZ);
            }
            if (soldier.group && soldier.group.position) {
                soldier.group.position.set(nextX, nextY, nextZ);
            }
        }

        _writeBackEnemyPositionToSources(soldierId, pos) {
            if (!soldierId || !pos) return;

            const aiMod = TacticalWarfare.EnemyTacticalAI;
            if (aiMod) {
                const agents = aiMod.agents || aiMod._agents || aiMod.enemies || aiMod._enemies || null;
                const agent = agents && typeof agents.get === 'function'
                    ? agents.get(soldierId)
                    : (Array.isArray(agents) ? agents.find((a) => a && (a.id === soldierId || a.soldierId === soldierId)) : null);
                if (agent) {
                    const aPos = this._resolveEntityPos(agent);
                    if (aPos) {
                        aPos.x = pos.x;
                        aPos.y = pos.y;
                        aPos.z = pos.z;
                    }
                    if (agent.soldier) {
                        this._syncEnemyMeshPosition(agent.soldier, pos);
                    }
                }
            }

            const locoMod = TacticalWarfare.EnemyWarzoneLocomotion;
            if (locoMod) {
                const states = locoMod.states || locoMod._states || locoMod.entries || null;
                const st = states && typeof states.get === 'function' ? states.get(soldierId) : null;
                if (st) {
                    const sPos = this._resolveEntityPos(st);
                    if (sPos) {
                        sPos.x = pos.x;
                        sPos.y = pos.y;
                        sPos.z = pos.z;
                    }
                }
            }
        }

        _collectCollisionBoxes(phys, spatialFilter) {
            const boxes = [];
            const seen = new Set();

            const addRawBox = (item) => {
                if (!item || seen.has(item)) return;
                seen.add(item);

                if (item.active === false || item.enabled === false || item.isObstacle === false || item.blocksMovement === false) {
                    return;
                }
                // 10_map_buildings.js 可行走階梯／斜坡由 getWalkableSurfaceHeightAt 處理高程抬升，不作為水平阻擋牆推開角色
                if (item.ramp) {
                    return;
                }

                const b = item.box || item.aabb || item.bounds || item;
                if (typeof b.minX === 'number' && typeof b.maxX === 'number' && typeof b.minZ === 'number' && typeof b.maxZ === 'number') {
                    boxes.push({
                        minX: b.minX,
                        maxX: b.maxX,
                        minY: typeof b.minY === 'number' ? b.minY : WORLD_MIN_Y,
                        maxY: typeof b.maxY === 'number' ? b.maxY : WORLD_MAX_Y,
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
                if (spatialFilter && typeof phys.queryCollidersNear === 'function') {
                    addCollection(phys.queryCollidersNear(spatialFilter.x, spatialFilter.z, spatialFilter.radius || 14));
                } else if (typeof phys.getColliders === 'function') {
                    addCollection(phys.getColliders());
                } else if (typeof phys.getObstacles === 'function') {
                    addCollection(phys.getObstacles());
                } else {
                    addCollection(phys.colliders);
                }
            }

            const terrainMod = TacticalWarfare.MapTerrainGround;
            if (terrainMod && Array.isArray(terrainMod.tunnelSegments)) {
                addCollection(terrainMod.tunnelSegments);
            }

            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod) {
                // 若提供區域查詢座標，優先透過 10_map_buildings.js 2D 空間雜湊網格做 O(1) 局部檢索
                if (spatialFilter && typeof bldgMod.queryCollidersNear === 'function') {
                    addCollection(bldgMod.queryCollidersNear(spatialFilter.x, spatialFilter.z, spatialFilter.radius || 14));
                } else {
                    if (typeof bldgMod.getColliders === 'function') addCollection(bldgMod.getColliders());
                    if (typeof bldgMod.getObstacles === 'function') addCollection(bldgMod.getObstacles());
                    if (typeof bldgMod.getBuildings === 'function') addCollection(bldgMod.getBuildings());
                    addCollection(bldgMod.colliders);
                    addCollection(bldgMod.obstacles);
                    addCollection(bldgMod.buildings);
                }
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

            return boxes;
        }

        _pushCircleOutOfAabb(pos, vel, radius, height, boxes) {
            if (!pos || !Array.isArray(boxes) || boxes.length === 0) return false;
            let moved = false;
            const feetY = typeof pos.y === 'number' ? pos.y : 0;
            const topY = feetY + (height || 1.72);
            const physCfg = TacticalWarfare.PhysicsCollision && TacticalWarfare.PhysicsCollision.PHYSICS_CONFIG;
            const stepHeight = (physCfg && typeof physCfg.defaultStepHeight === 'number') ? physCfg.defaultStepHeight : 0.34;

            for (let pass = 0; pass < 2; pass = pass + 1) {
                for (let i = 0; i < boxes.length; i = i + 1) {
                    const b = boxes[i];
                    const boxHeight = b.maxY - b.minY;
                    if (boxHeight <= stepHeight && feetY >= b.minY - 0.08 && feetY <= b.maxY) continue;
                    if (topY <= b.minY + 0.08 || feetY >= b.maxY - 0.08) continue;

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

            // 限制在 2000×2000 戰場安全邊界內（靶場與舊版街道由各自邊界牆約束）
            if (!this._isFiringRangeMode() && isMainBattlefieldMapId(this._normalizeMapId(null))) {
                const groundMod = TacticalWarfare.MapTerrainGround;
                const bldgMod = TacticalWarfare.MapBuildings;
                const bBounds = bldgMod && bldgMod.BATTLEFIELD_BOUNDS ? bldgMod.BATTLEFIELD_BOUNDS : null;
                const bounds = groundMod && typeof groundMod.getPlayBounds === 'function'
                    ? groundMod.getPlayBounds()
                    : (bBounds
                        ? { minX: bBounds.minX + 4, maxX: bBounds.maxX - 4, minZ: bBounds.minZ + 4, maxZ: bBounds.maxZ - 4 }
                        : { minX: -WARZONE_HALF_SIZE + 4, maxX: WARZONE_HALF_SIZE - 4, minZ: -WARZONE_HALF_SIZE + 4, maxZ: WARZONE_HALF_SIZE - 4 });
                const clampedX = clamp(pos.x, bounds.minX, bounds.maxX);
                const clampedZ = clamp(pos.z, bounds.minZ, bounds.maxZ);
                if (clampedX !== pos.x || clampedZ !== pos.z) {
                    pos.x = clampedX;
                    pos.z = clampedZ;
                    adjusted = true;
                }
            }

            let handledByPhys = false;
            if (phys) {
                if (typeof phys.resolveCircleObstacles === 'function') {
                    handledByPhys = true;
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
                    handledByPhys = true;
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
                    handledByPhys = true;
                    const moved = phys.pushOutOfObstacles(pos, radius, vel);
                    if (moved) adjusted = true;
                }
            }

            const localBoxes = (Array.isArray(boxes) && boxes.length > 0)
                ? boxes
                : this._collectCollisionBoxes(handledByPhys ? null : phys, { x: pos.x, z: pos.z, radius: 12 });

            if (Array.isArray(localBoxes) && localBoxes.length > 0 && this._pushCircleOutOfAabb(pos, vel, radius, charHeight, localBoxes)) {
                adjusted = true;
            }

            const curY = typeof pos.y === 'number' && !Number.isNaN(pos.y) ? pos.y : 0;
            const gy = this._resolveWalkableGroundY(pos.x, curY, pos.z);
            if (typeof pos.y !== 'number' || Number.isNaN(pos.y) || Math.abs(pos.y - gy) > 0.05) {
                pos.y = gy;
                adjusted = true;
            }

            return adjusted;
        }

        /**
         * 全圖七大都市分區、空中連廊、高架橋面、龍門吊高台與地下掩體隧道隨機敵軍出生點採樣器：
         * 1. 優先讀取 09_map_terrain_ground.js 與 10_map_buildings.js（getEnemySpawnCandidates）註冊的七大都市分區、高架橋、連廊、龍門吊高台與地下隧道錨點
         * 2. 不足時在 2000×2000 戰場進行隨機空間拒絕採樣並透過空間雜湊網格驗證 AABB 淨空
         */
        _sampleRandomWarzoneSpawns(count, playerPos) {
            const targetCount = Math.max(1, Math.floor(count || 12));
            const out = [];
            const phys = TacticalWarfare.PhysicsCollision;
            const groundMod = TacticalWarfare.MapTerrainGround;
            const bldgMod = TacticalWarfare.MapBuildings;
            const pX = playerPos && typeof playerPos.x === 'number' ? playerPos.x : 0;
            const pZ = playerPos && typeof playerPos.z === 'number' ? playerPos.z : 0;

            const isPointClear = (x, y, z, isTunnelAnchor) => {
                if (Math.hypot(x - pX, z - pZ) < 32.0) return false;
                for (let k = 0; k < out.length; k = k + 1) {
                    if (Math.hypot(x - out[k].x, z - out[k].z) < 6.5) return false;
                }
                if (isTunnelAnchor && !this._isEntityInTunnel(x, y + 0.5, z)) {
                    return false;
                }
                if (!isTunnelAnchor && groundMod && typeof groundMod.getSurfaceTypeAt === 'function') {
                    if (groundMod.getSurfaceTypeAt(x, z) === 'water') {
                        return false;
                    }
                }
                const nearbyBoxes = this._collectCollisionBoxes(phys, { x: x, z: z, radius: 6.0 });
                const feetY = y + 0.12;
                const headY = y + 1.75;
                const rad = 0.65;
                for (let i = 0; i < nearbyBoxes.length; i = i + 1) {
                    const b = nearbyBoxes[i];
                    if (headY <= b.minY || feetY >= b.maxY) continue;
                    if (x + rad > b.minX && x - rad < b.maxX && z + rad > b.minZ && z - rad < b.maxZ) {
                        return false;
                    }
                }
                return true;
            };

            // 1. 收集 09 / 10 / 11 地圖模組註冊的七大都市分區、高架橋、連廊、龍門吊與地下隧道錨點候選位置
            const candidatePool = [];
            const mapModules = [
                groundMod,
                bldgMod,
                TacticalWarfare.MapPropsCovers
            ];
            for (let m = 0; m < mapModules.length; m = m + 1) {
                const mod = mapModules[m];
                if (!mod) continue;
                let pts = null;
                if (typeof mod.getEnemySpawnCandidates === 'function') {
                    pts = mod.getEnemySpawnCandidates();
                } else if (typeof mod.getRandomSpawnPoints === 'function') {
                    pts = mod.getRandomSpawnPoints(targetCount * 2, playerPos);
                } else if (typeof mod.getSpawnPoints === 'function') {
                    pts = mod.getSpawnPoints();
                } else if (Array.isArray(mod.spawnPoints)) {
                    pts = mod.spawnPoints;
                }
                if (Array.isArray(pts)) {
                    for (let p = 0; p < pts.length; p = p + 1) {
                        const rawPt = pts[p];
                        if (rawPt && typeof rawPt.x === 'number' && typeof rawPt.z === 'number') {
                            const hasExplicitY = typeof rawPt.y === 'number' && !Number.isNaN(rawPt.y);
                            const hintY = hasExplicitY ? rawPt.y : 0;
                            const isTunnelPt = rawPt.sector === 'west_underground_tunnel' || (hasExplicitY && rawPt.y < -1.0);
                            const resolvedY = isTunnelPt
                                ? rawPt.y
                                : (hasExplicitY && rawPt.y > 1.0
                                    ? rawPt.y
                                    : this._resolveWalkableGroundY(rawPt.x, hintY, rawPt.z));
                            const districtTag = rawPt.district
                                || (bldgMod && typeof bldgMod.getDistrictAt === 'function' ? bldgMod.getDistrictAt(rawPt.x, rawPt.z) : null)
                                || (groundMod && typeof groundMod.getDistrictAt === 'function' ? groundMod.getDistrictAt(rawPt.x, rawPt.z) : null);
                            candidatePool.push({
                                x: rawPt.x,
                                y: resolvedY,
                                z: rawPt.z,
                                district: districtTag,
                                sector: rawPt.sector || (resolvedY < -1.0 ? 'west_underground_tunnel' : (resolvedY > 8.0 ? 'gantry_sniper_deck' : (districtTag || 'map_anchor')))
                            });
                        }
                    }
                }
            }

            // Fisher-Yates 洗牌打亂候選點
            for (let i = candidatePool.length - 1; i > 0; i = i - 1) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = candidatePool[i];
                candidatePool[i] = candidatePool[j];
                candidatePool[j] = tmp;
            }

            for (let i = 0; i < candidatePool.length && out.length < targetCount; i = i + 1) {
                const pt = candidatePool[i];
                const isTunnelAnchor = pt.sector === 'west_underground_tunnel' || pt.y < -1.0;
                if (isPointClear(pt.x, pt.y, pt.z, isTunnelAnchor)) {
                    out.push({ x: pt.x, y: pt.y, z: pt.z, sector: pt.sector, district: pt.district || null });
                }
            }

            // 2. 不足數量時，依據 10 BATTLEFIELD_BOUNDS / 09 TERRAIN_CONFIG 分區 X 軸邊界進行隨機空間拒絕採樣
            const bBounds = (bldgMod && bldgMod.BATTLEFIELD_BOUNDS) || null;
            const tCfg = (groundMod && groundMod.TERRAIN_CONFIG) || null;
            const westMaxX = bBounds && bBounds.westZone ? bBounds.westZone.maxX : (tCfg ? tCfg.westHillMaxX : -400.0);
            const eastMinX = bBounds && bBounds.eastZone ? bBounds.eastZone.minX : (tCfg ? tCfg.eastUrbanMinX : 400.0);
            const centralMinX = bBounds && bBounds.centralZone ? bBounds.centralZone.minX : westMaxX;
            const centralMaxX = bBounds && bBounds.centralZone ? bBounds.centralZone.maxX : eastMinX;

            const sectors = [
                { id: 'central_urban_core', minX: centralMinX + 10, maxX: centralMaxX - 10, minZ: -880, maxZ: 880 },
                { id: 'east_mixed_cbd', minX: eastMinX + 15, maxX: 920, minZ: -860, maxZ: 860 },
                { id: 'west_port_hills', minX: -920, maxX: westMaxX - 15, minZ: -860, maxZ: 860 }
            ];

            let attempts = 0;
            const maxAttempts = targetCount * 35;
            while (out.length < targetCount && attempts < maxAttempts) {
                attempts = attempts + 1;
                const sec = sectors[(out.length + attempts) % sectors.length];
                let rx;
                let rz;
                if (Math.random() < 0.70) {
                    const ang = Math.random() * Math.PI * 2;
                    const dist = 55 + Math.random() * 285;
                    rx = clamp(pX + Math.cos(ang) * dist, -WARZONE_HALF_SIZE + 40, WARZONE_HALF_SIZE - 40);
                    rz = clamp(pZ + Math.sin(ang) * dist, -WARZONE_HALF_SIZE + 40, WARZONE_HALF_SIZE - 40);
                } else {
                    rx = sec.minX + Math.random() * (sec.maxX - sec.minX);
                    rz = sec.minZ + Math.random() * (sec.maxZ - sec.minZ);
                }

                const ry = this._resolveWalkableGroundY(rx, 0, rz);
                if (isPointClear(rx, ry, rz, false)) {
                    const districtTag = (bldgMod && typeof bldgMod.getDistrictAt === 'function')
                        ? bldgMod.getDistrictAt(rx, rz)
                        : null;
                    out.push({ x: rx, y: ry, z: rz, sector: districtTag || sec.id, district: districtTag });
                }
            }

            return out;
        }

        _resolveCharacterEntityCollisions(moveRes) {
            const phys = TacticalWarfare.PhysicsCollision;
            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (!meshMgr || typeof meshMgr.getAllSoldiers !== 'function') return false;

            const soldiers = meshMgr.getAllSoldiers();
            const hasEnemies = Array.isArray(soldiers) && soldiers.length > 0;
            const playerMove = TacticalWarfare.PlayerMovement;
            const playerPos = (moveRes && moveRes.position) || (playerMove && playerMove.position) || null;
            const playerVel = (playerMove && playerMove.velocity) || null;
            const playerRadius = (playerMove && (playerMove.radius || playerMove.capsuleRadius)) || 0.44;
            const playerHeight = (playerMove && playerMove.height) || 1.72;

            if (playerPos) {
                const playerBoxes = this._collectCollisionBoxes(phys, { x: playerPos.x, z: playerPos.z, radius: 14 });
                this._resolveObstacleCollisionForPos(phys, playerPos, playerVel, playerRadius, playerHeight, playerBoxes);
                if (playerMove && playerMove.position && playerMove.position !== playerPos) {
                    playerMove.position.x = playerPos.x;
                    playerMove.position.y = playerPos.y;
                    playerMove.position.z = playerPos.z;
                }
            }

            if (!hasEnemies) return false;

            const enemyRadius = 0.44;
            const minPairDist = playerRadius + enemyRadius + 0.06;
            const minEnemyDist = enemyRadius * 2.0 + 0.08;
            let anyEnemyMoved = false;
            const resolvedEnemyEntries = [];

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || s.alive === false) continue;
                const pos = this._resolveEntityPos(s);
                if (!pos) continue;

                const eBoxes = this._collectCollisionBoxes(phys, { x: pos.x, z: pos.z, radius: 10 });
                const movedObs = this._resolveObstacleCollisionForPos(phys, pos, this._resolveEntityVel(s), enemyRadius, 1.72, eBoxes);
                if (movedObs) {
                    anyEnemyMoved = true;
                }
                resolvedEnemyEntries.push({ soldier: s, pos: pos });
            }

            for (let pass = 0; pass < 2; pass = pass + 1) {
                for (let i = 0; i < resolvedEnemyEntries.length; i = i + 1) {
                    const entryA = resolvedEnemyEntries[i];
                    const posA = entryA.pos;

                    if (playerPos && Math.abs((posA.y || 0) - (playerPos.y || 0)) < 1.65) {
                        const dx = posA.x - playerPos.x;
                        const dz = posA.z - playerPos.z;
                        const distSq = dx * dx + dz * dz;
                        if (distSq < minPairDist * minPairDist) {
                            const dist = Math.sqrt(distSq);
                            const nx = dist > 1e-4 ? dx / dist : 1;
                            const nz = dist > 1e-4 ? dz / dist : 0;
                            const overlap = minPairDist - dist;

                            playerPos.x -= nx * (overlap * 0.45);
                            playerPos.z -= nz * (overlap * 0.45);
                            posA.x += nx * (overlap * 0.55);
                            posA.z += nz * (overlap * 0.55);

                            const pBoxes = this._collectCollisionBoxes(phys, { x: playerPos.x, z: playerPos.z, radius: 8 });
                            const aBoxes = this._collectCollisionBoxes(phys, { x: posA.x, z: posA.z, radius: 8 });
                            this._resolveObstacleCollisionForPos(phys, playerPos, playerVel, playerRadius, playerHeight, pBoxes);
                            this._resolveObstacleCollisionForPos(phys, posA, this._resolveEntityVel(entryA.soldier), enemyRadius, 1.72, aBoxes);
                            anyEnemyMoved = true;
                        }
                    }

                    for (let j = i + 1; j < resolvedEnemyEntries.length; j = j + 1) {
                        const entryB = resolvedEnemyEntries[j];
                        const posB = entryB.pos;
                        if (Math.abs((posA.y || 0) - (posB.y || 0)) >= 1.65) continue;

                        const dx = posB.x - posA.x;
                        const dz = posB.z - posA.z;
                        const distSq = dx * dx + dz * dz;
                        if (distSq < minEnemyDist * minEnemyDist) {
                            const dist = Math.sqrt(distSq);
                            const nx = dist > 1e-4 ? dx / dist : 0.7071;
                            const nz = dist > 1e-4 ? dz / dist : 0.7071;
                            const push = (minEnemyDist - dist) * 0.5;

                            posA.x -= nx * push;
                            posA.z -= nz * push;
                            posB.x += nx * push;
                            posB.z += nz * push;

                            const aBoxes = this._collectCollisionBoxes(phys, { x: posA.x, z: posA.z, radius: 8 });
                            const bBoxes = this._collectCollisionBoxes(phys, { x: posB.x, z: posB.z, radius: 8 });
                            this._resolveObstacleCollisionForPos(phys, posA, this._resolveEntityVel(entryA.soldier), enemyRadius, 1.72, aBoxes);
                            this._resolveObstacleCollisionForPos(phys, posB, this._resolveEntityVel(entryB.soldier), enemyRadius, 1.72, bBoxes);
                            anyEnemyMoved = true;
                        }
                    }
                }
            }

            if (anyEnemyMoved) {
                for (let i = 0; i < resolvedEnemyEntries.length; i = i + 1) {
                    const item = resolvedEnemyEntries[i];
                    this._syncEnemyMeshPosition(item.soldier, item.pos);
                    this._writeBackEnemyPositionToSources(item.soldier.id, item.pos);
                }
            }

            return anyEnemyMoved;
        }

        _amplifyThighPushBack(soldiers) {
            return Array.isArray(soldiers) ? soldiers.length : 0;
        }

        _syncEnemyMatricesAfterIk(soldiers) {
            if (!Array.isArray(soldiers) || soldiers.length === 0) return;

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s) continue;

                const meshObj = s.rootGroup || s.mesh || s.group || null;
                if (meshObj && typeof meshObj.updateMatrixWorld === 'function') {
                    meshObj.updateMatrixWorld(true);
                }

                if (typeof s.syncBoneMatrices === 'function') {
                    s.syncBoneMatrices();
                } else if (typeof s.updatePoseMatrices === 'function') {
                    s.updatePoseMatrices();
                }
            }
        }

        _updateEnemySimulation(dt, playerCtx, moveRes) {
            if (this._isFiringRangeMode()) {
                return;
            }

            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (meshMgr && typeof meshMgr.update === 'function') {
                meshMgr.update(dt, playerCtx);
            }

            const aiMod = TacticalWarfare.EnemyTacticalAI;
            if (aiMod && typeof aiMod.update === 'function') {
                aiMod.update(dt, playerCtx);
            }

            const locoMod = TacticalWarfare.EnemyWarzoneLocomotion;
            if (locoMod && typeof locoMod.update === 'function') {
                locoMod.update(dt, playerCtx);
            }

            if (!meshMgr || typeof meshMgr.getAllSoldiers !== 'function') {
                return;
            }

            const soldiers = meshMgr.getAllSoldiers();
            if (!Array.isArray(soldiers) || soldiers.length === 0) {
                return;
            }

            const now = this._elapsedTime;
            const actualDt = this._lastEnemySyncTime > 0
                ? clamp(now - this._lastEnemySyncTime, 1 / 240, 0.1)
                : clamp(dt || 1 / 60, 1 / 240, 0.1);
            this._lastEnemySyncTime = now;

            const aiMap = new Map();
            if (aiMod) {
                const agents = aiMod.agents || aiMod._agents || aiMod.enemies || aiMod._enemies || null;
                if (agents && typeof agents.forEach === 'function') {
                    agents.forEach((ag, key) => {
                        if (ag) aiMap.set(ag.id || ag.soldierId || key, ag);
                    });
                } else if (Array.isArray(agents)) {
                    for (let i = 0; i < agents.length; i = i + 1) {
                        const ag = agents[i];
                        if (ag) aiMap.set(ag.id || ag.soldierId || ('enemy_' + i), ag);
                    }
                }
            }

            const locoMap = new Map();
            if (locoMod) {
                const states = locoMod.states || locoMod._states || locoMod.entries || null;
                if (states && typeof states.forEach === 'function') {
                    states.forEach((st, key) => {
                        if (st) locoMap.set(st.id || st.soldierId || key, st);
                    });
                }
            }

            const aliveIds = new Set();

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s) continue;
                const id = s.id || ('enemy_' + i);
                aliveIds.add(id);

                if (s.alive === false) {
                    this._legBaselineBySoldier.delete(id);
                    continue;
                }

                const aiSrc = aiMap.get(id) || null;
                const locoSrc = locoMap.get(id) || null;

                let srcPos = this._resolveEntityPos(aiSrc)
                    || this._resolveEntityPos(locoSrc)
                    || this._resolveEntityPos(s);
                const sPos = this._resolveEntityPos(s);

                if (!srcPos && sPos) {
                    srcPos = sPos;
                }

                if (srcPos) {
                    const prev = this._legBaselineBySoldier.get(id);
                    let dx = 0;
                    let dz = 0;
                    if (prev) {
                        dx = srcPos.x - prev.lastX;
                        dz = srcPos.z - prev.lastZ;
                    }

                    const vel = this._resolveEntityVel(aiSrc)
                        || this._resolveEntityVel(locoSrc)
                        || this._resolveEntityVel(s);

                    let vx = vel ? (vel.x || 0) : 0;
                    let vz = vel ? (vel.z || 0) : 0;

                    if (Math.hypot(dx, dz) > 1e-4) {
                        vx = dx / actualDt;
                        vz = dz / actualDt;
                    }

                    let yaw = typeof (aiSrc && aiSrc.yaw) === 'number'
                        ? aiSrc.yaw
                        : (typeof (locoSrc && locoSrc.yaw) === 'number'
                            ? locoSrc.yaw
                            : (typeof s.yaw === 'number'
                                ? s.yaw
                                : (s.rootGroup && s.rootGroup.rotation ? s.rootGroup.rotation.y : 0)));

                    const forwardX = -Math.sin(yaw);
                    const forwardZ = -Math.cos(yaw);
                    const rightX = Math.cos(yaw);
                    const rightZ = -Math.sin(yaw);

                    let forwardSpeed = vx * forwardX + vz * forwardZ;
                    let rightSpeed = vx * rightX + vz * rightZ;
                    let speed = Math.hypot(vx, vz);

                    const explicitMoving = Boolean(
                        (aiSrc && (aiSrc.isMoving || aiSrc.moving)) ||
                        (locoSrc && (locoSrc.isMoving || locoSrc.moving)) ||
                        s.isMoving
                    );

                    const isCrouching = Boolean(
                        (aiSrc && aiSrc.isCrouching) ||
                        (locoSrc && locoSrc.isCrouching) ||
                        s.isCrouching
                    );

                    const explicitStrafing = Boolean(
                        (aiSrc && (aiSrc.isStrafing || aiSrc.strafing)) ||
                        (locoSrc && (locoSrc.isStrafing || locoSrc.strafing)) ||
                        s.isStrafing
                    );

                    const explicitRun = Boolean(
                        (aiSrc && (aiSrc.isRunning || aiSrc.isSprinting)) ||
                        (locoSrc && (locoSrc.isRunning || locoSrc.isSprinting)) ||
                        s.isRunning || s.isSprinting
                    );

                    const explicitWalk = Boolean(
                        (aiSrc && aiSrc.isWalking) ||
                        (locoSrc && locoSrc.isWalking) ||
                        s.isWalking
                    );

                    if (explicitMoving && speed < 0.15) {
                        const fallbackSpd = resolveEnemyFallbackMoveSpeed(isCrouching, explicitRun, explicitWalk);
                        if (explicitStrafing) {
                            const strafeDir = (aiSrc && typeof aiSrc.strafeDir === 'number' && aiSrc.strafeDir !== 0)
                                ? Math.sign(aiSrc.strafeDir)
                                : 1;
                            rightSpeed = strafeDir * fallbackSpd;
                            forwardSpeed = 0;
                        } else {
                            forwardSpeed = fallbackSpd;
                            rightSpeed = 0;
                        }
                        speed = fallbackSpd;
                    }

                    const isMoving = explicitMoving || speed > 0.08;
                    const isCrabWalking = classifyCrabFromSpeeds(isMoving, forwardSpeed, rightSpeed, explicitStrafing);

                    const curGroundedY = this._resolveWalkableGroundY(srcPos.x, srcPos.y, srcPos.z);
                    if (typeof srcPos.y !== 'number' || Number.isNaN(srcPos.y) || Math.abs(srcPos.y - curGroundedY) > 0.05) {
                        srcPos.y = curGroundedY;
                    }

                    this._syncEnemyMeshPosition(s, srcPos);

                    if (s.rootGroup && s.rootGroup.rotation && typeof yaw === 'number') {
                        s.rootGroup.rotation.y = yaw;
                    }

                    s.yaw = yaw;
                    s.isMoving = isMoving;
                    s.isCrouching = isCrouching;
                    s.isStrafing = isCrabWalking || explicitStrafing;
                    s.isCrabWalking = isCrabWalking;
                    s.moveSpeed = isMoving ? speed : 0;
                    s.forwardSpeed = isMoving ? forwardSpeed : 0;
                    s.rightSpeed = isMoving ? rightSpeed : 0;

                    if (s.gaitState && typeof s.gaitState === 'object') {
                        s.gaitState.isMoving = isMoving;
                        s.gaitState.isCrouching = isCrouching;
                        s.gaitState.isStrafing = s.isStrafing;
                        s.gaitState.isCrabWalking = isCrabWalking;
                        s.gaitState.moveSpeed = s.moveSpeed;
                        s.gaitState.forwardSpeed = s.forwardSpeed;
                        s.gaitState.rightSpeed = s.rightSpeed;
                    }

                    if (s.ikState && typeof s.ikState === 'object') {
                        s.ikState.isMoving = isMoving;
                        s.ikState.isCrouching = isCrouching;
                        s.ikState.isStrafing = s.isStrafing;
                        s.ikState.isCrabWalking = isCrabWalking;
                        s.ikState.moveSpeed = s.moveSpeed;
                        s.ikState.forwardSpeed = s.forwardSpeed;
                        s.ikState.rightSpeed = s.rightSpeed;
                    }

                    this._legBaselineBySoldier.set(id, {
                        lastX: srcPos.x,
                        lastZ: srcPos.z,
                        leftThighPitch: s.ikState ? (s.ikState.leftThighPitch || 0) : 0,
                        rightThighPitch: s.ikState ? (s.ikState.rightThighPitch || 0) : 0,
                        leftKneePitch: s.ikState ? (s.ikState.leftKneePitch || 0) : 0,
                        rightKneePitch: s.ikState ? (s.ikState.rightKneePitch || 0) : 0
                    });
                }
            }

            this._resolveCharacterEntityCollisions(moveRes);

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || s.alive === false) continue;
                const id = s.id || ('enemy_' + i);
                const sPos = this._resolveEntityPos(s);
                const rec = this._legBaselineBySoldier.get(id);
                if (sPos && rec) {
                    rec.lastX = sPos.x;
                    rec.lastZ = sPos.z;
                }
            }

            for (const key of this._legBaselineBySoldier.keys()) {
                if (!aliveIds.has(key)) {
                    this._legBaselineBySoldier.delete(key);
                }
            }
        }

        _updateEnemyUpperLowerIK(dt, playerCtx) {
            if (this._isFiringRangeMode()) {
                return;
            }
            const ikMod = TacticalWarfare.EnemyUpperLowerIK;
            if (!ikMod || typeof ikMod.update !== 'function') {
                return;
            }

            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            const soldiers = meshMgr && typeof meshMgr.getAllSoldiers === 'function'
                ? meshMgr.getAllSoldiers()
                : [];

            if (Array.isArray(soldiers) && soldiers.length > 0) {
                for (let i = 0; i < soldiers.length; i = i + 1) {
                    const s = soldiers[i];
                    if (!s || s.alive === false) continue;
                    const id = s.id || ('enemy_' + i);
                    const rec = this._legBaselineBySoldier.get(id);
                    if (rec && s.ikState && typeof s.ikState === 'object') {
                        rec.leftThighPitch = s.ikState.leftThighPitch || 0;
                        rec.rightThighPitch = s.ikState.rightThighPitch || 0;
                        rec.leftKneePitch = s.ikState.leftKneePitch || 0;
                        rec.rightKneePitch = s.ikState.rightKneePitch || 0;
                    }
                }
            }

            ikMod.update(dt, playerCtx);

            if (Array.isArray(soldiers) && soldiers.length > 0) {
                syncCompactEnemyGaitAfterStep(soldiers, this._legBaselineBySoldier);
                this._amplifyThighPushBack(soldiers);
                this._syncEnemyMatricesAfterIk(soldiers);
            }
        }

        _syncMapForCurrentState(force) {
            const bldgMod = TacticalWarfare.MapBuildings;
            const terrainMod = TacticalWarfare.MapTerrainGround;
            const propsMod = TacticalWarfare.MapPropsCovers;
            if (!bldgMod && !terrainMod && !propsMod) return;

            const pbrCtx = this._getPbrContextPayload();
            const rawMapId = GameState && typeof GameState.get === 'function'
                ? GameState.get('world.mapId', DEFAULT_WARZONE_MAP_ID)
                : DEFAULT_WARZONE_MAP_ID;
            const targetMapId = this._normalizeMapId(rawMapId);

            const bldgMismatch = Boolean(bldgMod && bldgMod.initialized && !this._isSameMapGroup(bldgMod.currentMapId, targetMapId));
            const terrainMismatch = Boolean(terrainMod && terrainMod.initialized && !this._isSameMapGroup(terrainMod.currentMapId, targetMapId));
            const propsMismatch = Boolean(propsMod && propsMod.initialized && !this._isSameMapGroup(propsMod.currentMapId, targetMapId));

            if (force || bldgMismatch || terrainMismatch || propsMismatch) {
                const terrainMeta = {
                    architectConstraints: (bldgMod && bldgMod.ARCHITECT_CONSTRAINTS) || (terrainMod && terrainMod.ARCHITECT_CONSTRAINTS) || pbrCtx.architectConstraints || null,
                    districtTypes: (bldgMod && bldgMod.DISTRICT_TYPES) || (terrainMod && terrainMod.DISTRICT_TYPES) || pbrCtx.districtTypes || null,
                    landmarkSpecs: (bldgMod && bldgMod.LANDMARK_SPECS) || (terrainMod && terrainMod.LANDMARK_SPECS) || pbrCtx.landmarkSpecs || null,
                    battlefieldBounds: (bldgMod && bldgMod.BATTLEFIELD_BOUNDS) || pbrCtx.battlefieldBounds || null,
                    westTunnelSpec: (bldgMod && bldgMod.WEST_TUNNEL_SPEC) || pbrCtx.westTunnelSpec || null
                };
                if (terrainMod && terrainMod.initialized && typeof terrainMod.setMap === 'function') {
                    terrainMod.setMap(targetMapId, Object.assign({ mapSize: WARZONE_WORLD_SIZE, buildings: bldgMod }, pbrCtx, terrainMeta));
                }
                if (bldgMod && bldgMod.initialized && typeof bldgMod.setMap === 'function') {
                    bldgMod.setMap(targetMapId, Object.assign({ mapSize: WARZONE_WORLD_SIZE, terrain: terrainMod }, pbrCtx, terrainMeta));
                }
                if (propsMod && propsMod.initialized && typeof propsMod.setMap === 'function') {
                    propsMod.setMap(targetMapId, Object.assign({ mapSize: WARZONE_WORLD_SIZE, terrain: terrainMod, buildings: bldgMod }, pbrCtx, terrainMeta));
                }
            }
        }

        _getSelectedWeaponId(fallback) {
            const def = fallback || this._activeWeaponId || 'M4A1';
            if (!GameState || typeof GameState.get !== 'function') {
                return def;
            }
            return GameState.get('weapon.currentId', null)
                || GameState.get('loadout.primaryWeaponId', null)
                || GameState.get('loadout.selectedWeaponId', null)
                || GameState.get('lobby.selectedWeaponId', null)
                || def;
        }

        _getCurrentPhase() {
            if (!GameState || typeof GameState.get !== 'function') {
                return 'lobby';
            }
            return GameState.get('game.phase', null)
                || GameState.get('match.phase', null)
                || 'lobby';
        }

        _syncLobbyShowcaseAttachments(force) {
            const lobby3d = TacticalWarfare.UiLobby3d;
            if (!lobby3d) return;

            const weaponId = this._getSelectedWeaponId('M4A1');
            let attachments = null;
            if (GameState && typeof GameState.get === 'function') {
                attachments = GameState.get('weapon.attachments.' + weaponId, null)
                    || GameState.get('loadout.attachments.' + weaponId, null)
                    || GameState.get('weapon.attachments', null)
                    || GameState.get('loadout.attachments', null);
            }

            if (attachments && typeof lobby3d.syncAttachments === 'function') {
                lobby3d.syncAttachments(weaponId, attachments, Boolean(force));
            } else if (attachments && typeof lobby3d.setAttachments === 'function') {
                lobby3d.setAttachments(attachments, weaponId);
            } else if (typeof lobby3d.refreshShowcase === 'function') {
                lobby3d.refreshShowcase(force);
            }
        }

        _getInputController() {
            return TacticalWarfare.InputController
                || TacticalWarfare.InputSystem
                || null;
        }

        _resolveSceneAndCamera() {
            const rc = TacticalWarfare.RendererCore;
            const scene = (rc && typeof rc.getScene === 'function' && rc.getScene())
                || (rc && rc.scene)
                || null;
            const camera = (rc && typeof rc.getCamera === 'function' && rc.getCamera())
                || (rc && rc.camera)
                || null;
            const weaponCamera = (rc && typeof rc.getWeaponCamera === 'function' && rc.getWeaponCamera())
                || (rc && rc.weaponCamera)
                || camera;
            const renderer = (rc && typeof rc.getRenderer === 'function' && rc.getRenderer())
                || (rc && rc.renderer)
                || null;
            return {
                scene: scene,
                camera: camera,
                weaponCamera: weaponCamera,
                renderer: renderer
            };
        }

        _ensureHandsController(scene, camera, weaponCamera) {
            if (this._handsController) {
                return this._handsController;
            }
            const handsMod = TacticalWarfare.FirstPersonHands
                || TacticalWarfare.PlayerHands
                || TacticalWarfare.HandsRig
                || null;
            if (!handsMod) return null;

            const targetCam = weaponCamera || camera;
            if (typeof handsMod.init === 'function' && !handsMod.initialized) {
                handsMod.init({
                    scene: scene,
                    camera: targetCam,
                    weaponCamera: targetCam
                });
            }
            this._handsController = handsMod;
            if (targetCam && handsMod.rootGroup && handsMod.rootGroup.parent !== targetCam) {
                targetCam.add(handsMod.rootGroup);
            }
            return this._handsController;
        }

        _setHandsVisible(visible) {
            const flag = Boolean(visible);
            this._handsVisible = flag;
            const hc = this._handsController;
            if (!hc) return;

            if (typeof hc.setVisible === 'function') {
                hc.setVisible(flag);
            }
            if (hc.rootGroup) {
                hc.rootGroup.visible = flag;
            }
            if (hc.group) {
                hc.group.visible = flag;
            }
        }

        _setGamePhase(nextPhase) {
            if (!GameState) return;
            if (typeof GameState.patch === 'function') {
                GameState.patch('game', { phase: nextPhase }, true);
                GameState.patch('match', { phase: nextPhase }, true);
            } else if (typeof GameState.set === 'function') {
                GameState.set('game.phase', nextPhase, true);
                GameState.set('match.phase', nextPhase, true);
            }
        }

        _syncPlayerMovementState(moveRes, isSprinting, bobArg, dt) {
            if (!GameState) return;
            const pm = TacticalWarfare.PlayerMovement;
            const pos = (moveRes && moveRes.position) || (pm && pm.position) || null;
            const vel = (pm && pm.velocity) || null;

            const speed = vel ? Math.hypot(vel.x || 0, vel.z || 0) : 0;
            const isMoving = speed > 0.12;
            const isCrouching = Boolean((moveRes && moveRes.isCrouching) || (pm && pm.isCrouching));
            const isGrounded = moveRes && typeof moveRes.isGrounded === 'boolean'
                ? moveRes.isGrounded
                : (pm && typeof pm.isGrounded === 'boolean' ? pm.isGrounded : true);
            const sprintFlag = Boolean(isSprinting && isMoving && !isCrouching);

            let districtTag = null;
            if (pos) {
                const bldgMod = TacticalWarfare.MapBuildings;
                const groundMod = TacticalWarfare.MapTerrainGround;
                if (bldgMod && typeof bldgMod.getDistrictAt === 'function') {
                    districtTag = bldgMod.getDistrictAt(pos.x, pos.z);
                } else if (groundMod && typeof groundMod.getDistrictAt === 'function') {
                    districtTag = groundMod.getDistrictAt(pos.x, pos.z);
                }
            }

            const patchObj = {
                isMoving: isMoving,
                isSprinting: sprintFlag,
                isCrouching: isCrouching,
                isGrounded: isGrounded,
                moveSpeed: speed
            };
            if (districtTag) {
                patchObj.currentDistrict = districtTag;
            }
            if (pos) {
                patchObj.position = { x: pos.x, y: pos.y, z: pos.z };
            }

            if (typeof GameState.patch === 'function') {
                GameState.patch('player', patchObj, true);
            } else if (typeof GameState.set === 'function') {
                GameState.set('player.isMoving', isMoving, true);
                GameState.set('player.isSprinting', sprintFlag, true);
                GameState.set('player.isCrouching', isCrouching, true);
                GameState.set('player.isGrounded', isGrounded, true);
                GameState.set('player.moveSpeed', speed, true);
                if (districtTag) {
                    GameState.set('player.currentDistrict', districtTag, true);
                }
                if (pos) {
                    GameState.set('player.position', { x: pos.x, y: pos.y, z: pos.z }, true);
                }
            }
        }

        _getWeaponEntries() {
            const entries = [];
            for (let i = 0; i < WEAPON_MODULES.length; i = i + 1) {
                const spec = WEAPON_MODULES[i];
                const mod = resolveNamespaceModule(spec.keys);
                if (mod) {
                    entries.push({ id: spec.id, mod: mod });
                }
            }
            return entries;
        }

        _applyActiveWeaponVisibility(weaponId, opts) {
            const targetId = weaponId || this._getSelectedWeaponId('M4A1');
            this._activeWeaponId = targetId;

            const entries = this._getWeaponEntries();
            const showWeapons = this._handsVisible && !(opts && opts.hideAll);

            for (let i = 0; i < entries.length; i = i + 1) {
                const entry = entries[i];
                const isSelected = showWeapons && (entry.id === targetId);
                const mod = entry.mod;

                if (typeof mod.setVisible === 'function') {
                    mod.setVisible(isSelected);
                }
                if (typeof mod.setActive === 'function') {
                    mod.setActive(isSelected);
                }
                if (mod.rootGroup) {
                    mod.rootGroup.visible = isSelected;
                }
                if (mod.weaponGroup) {
                    mod.weaponGroup.visible = isSelected;
                }
                if (mod.group) {
                    mod.group.visible = isSelected;
                }
            }

            if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil.setActiveWeapon === 'function') {
                if (TacticalWarfare.BallisticsRecoil.activeWeaponId !== targetId) {
                    TacticalWarfare.BallisticsRecoil.setActiveWeapon(targetId);
                }
            }

            if (GameState) {
                if (typeof GameState.patch === 'function') {
                    GameState.patch('weapon', { currentId: targetId }, true);
                } else if (typeof GameState.set === 'function') {
                    GameState.set('weapon.currentId', targetId, true);
                }
            }
        }

        _checkWarzoneQuickSwitchToX16() {
            if (this._isFiringRangeMode()) return;
            const br = TacticalWarfare.BallisticsRecoil;
            if (!br || this._activeWeaponId === 'X16') return;

            const mag = typeof br.currentAmmo === 'number'
                ? br.currentAmmo
                : (GameState && typeof GameState.get === 'function' ? GameState.get('weapon.ammoInMag', null) : null);
            const reserve = typeof br.reserveAmmo === 'number'
                ? br.reserveAmmo
                : (GameState && typeof GameState.get === 'function' ? GameState.get('weapon.reserveAmmo', null) : null);

            if (typeof mag === 'number' && typeof reserve === 'number') {
                if (mag <= 0 && reserve <= 0 && this._lastAmmoCount !== 0) {
                    this._lastAmmoCount = 0;
                    if (EventBus && Events.WEAPON_SWITCH) {
                        EventBus.emit(Events.WEAPON_SWITCH, { weaponId: 'X16', reason: 'out_of_ammo' });
                    } else {
                        this._applyActiveWeaponVisibility('X16');
                    }
                } else if (mag > 0) {
                    this._lastAmmoCount = mag;
                }
            }
        }

        _clearEventSubscriptions() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                const unsub = this._unsubscribers[i];
                if (typeof unsub === 'function') {
                    unsub();
                }
            }
            this._unsubscribers.length = 0;
        }

        init(options) {
            const opts = options || {};

            // 1. 初始化 3D 渲染核心
            if (TacticalWarfare.RendererCore && typeof TacticalWarfare.RendererCore.init === 'function' && !TacticalWarfare.RendererCore.initialized) {
                TacticalWarfare.RendererCore.init(opts.renderer || {});
            }

            const resolvedView = this._resolveSceneAndCamera();
            const scene = resolvedView.scene;
            const camera = resolvedView.camera;
            const weaponCamera = resolvedView.weaponCamera;

            const currentPhase = this._getCurrentPhase();
            const showFpWeapons = currentPhase === 'combat';

            // 1.5 解析並初始化 07 程序化 PBR 材質工廠（統一提供給 09 地形、10 建築、11 掩體道具、12 彈孔與 13 爆裂物）
            const pbrFactory = this._getPbrTextureFactory();
            if (pbrFactory && typeof pbrFactory.init === 'function' && !pbrFactory.initialized) {
                pbrFactory.init(opts.pbr || {});
            }
            const pbrCtx = this._getPbrContextPayload(pbrFactory);

            // 2. 初始化大氣光影與距離霧效（Fog）
            const atmosMod = TacticalWarfare.AtmosphereLighting || TacticalWarfare.LightingAtmosphere || null;
            if (atmosMod && typeof atmosMod.init === 'function' && !atmosMod.initialized) {
                atmosMod.init({ scene: scene, mapSize: WARZONE_WORLD_SIZE });
            }

            // 3. 初始化物理碰撞與射線檢測系統（同步對接 09 地形、西側地下隧道與 20×20 都市街區規範常數）
            const terrainMod = TacticalWarfare.MapTerrainGround || null;
            const bldgMod = TacticalWarfare.MapBuildings || null;
            const terrainConfig = (terrainMod && terrainMod.TERRAIN_CONFIG) || null;
            const tunnelLayout = (bldgMod && bldgMod.WEST_TUNNEL_SPEC) || (terrainMod && terrainMod.WEST_TUNNEL_LAYOUT) || pbrCtx.westTunnelSpec || null;
            const architectConstraints = (bldgMod && bldgMod.ARCHITECT_CONSTRAINTS) || (terrainMod && terrainMod.ARCHITECT_CONSTRAINTS) || pbrCtx.architectConstraints || null;
            const districtTypes = (bldgMod && bldgMod.DISTRICT_TYPES) || (terrainMod && terrainMod.DISTRICT_TYPES) || pbrCtx.districtTypes || null;
            const landmarkSpecs = (bldgMod && bldgMod.LANDMARK_SPECS) || (terrainMod && terrainMod.LANDMARK_SPECS) || pbrCtx.landmarkSpecs || null;
            const battlefieldBounds = (bldgMod && bldgMod.BATTLEFIELD_BOUNDS) || pbrCtx.battlefieldBounds || null;

            if (TacticalWarfare.PhysicsCollision && typeof TacticalWarfare.PhysicsCollision.init === 'function' && !TacticalWarfare.PhysicsCollision.initialized) {
                TacticalWarfare.PhysicsCollision.init({
                    scene: scene,
                    mapSize: WARZONE_WORLD_SIZE,
                    terrainConfig: terrainConfig,
                    tunnelLayout: tunnelLayout,
                    architectConstraints: architectConstraints,
                    districtTypes: districtTypes,
                    landmarkSpecs: landmarkSpecs,
                    battlefieldBounds: battlefieldBounds,
                    getGroundHeight: (x, z, currentY) => this._resolveWalkableGroundY(x, currentY, z)
                });
            }

            // 4. 初始化 09 地形高度圖、20×20 都市街區網格、高架路網、西側地下混凝土隧道與靶場地坪（同時註冊邊界與隧道 AABB 碰撞）
            const initialMapId = this._normalizeMapId(
                opts.mapId || (GameState && typeof GameState.get === 'function' ? GameState.get('world.mapId', DEFAULT_WARZONE_MAP_ID) : DEFAULT_WARZONE_MAP_ID)
            );
            if (terrainMod && typeof terrainMod.init === 'function' && !terrainMod.initialized) {
                terrainMod.init(Object.assign({
                    scene: scene,
                    physics: TacticalWarfare.PhysicsCollision,
                    buildings: bldgMod || null,
                    mapId: initialMapId,
                    mapSize: WARZONE_WORLD_SIZE
                }, pbrCtx, {
                    architectConstraints: architectConstraints,
                    districtTypes: districtTypes,
                    landmarkSpecs: landmarkSpecs
                }));
            }

            // 5. 初始化 10 工程級七大都市分區建築系統（蒼穹通訊塔與環形金融中心＋摩天商業金融區＋高密度商住混合區＋現代科技園區退台公寓＋臨海自動化貨櫃港口＋都市高架橋立體交通網＋市政中心廣場＋2D空間雜湊網格）
            if (bldgMod && typeof bldgMod.init === 'function' && !bldgMod.initialized) {
                bldgMod.init(Object.assign({
                    scene: scene,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: terrainMod,
                    districtTypes: districtTypes,
                    landmarkSpecs: landmarkSpecs,
                    battlefieldBounds: battlefieldBounds,
                    westTunnelSpec: tunnelLayout,
                    mapId: initialMapId,
                    mapSize: WARZONE_WORLD_SIZE
                }, pbrCtx, {
                    architectConstraints: architectConstraints
                }));
            }

            if (TacticalWarfare.MapPropsCovers && typeof TacticalWarfare.MapPropsCovers.init === 'function' && !TacticalWarfare.MapPropsCovers.initialized) {
                TacticalWarfare.MapPropsCovers.init(Object.assign({
                    scene: scene,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: terrainMod,
                    buildings: bldgMod,
                    districtTypes: districtTypes,
                    landmarkSpecs: landmarkSpecs,
                    mapId: initialMapId,
                    mapSize: WARZONE_WORLD_SIZE
                }, pbrCtx, {
                    architectConstraints: architectConstraints
                }));
            }

            if (TacticalWarfare.DecalsBulletHoles && typeof TacticalWarfare.DecalsBulletHoles.init === 'function' && !TacticalWarfare.DecalsBulletHoles.initialized) {
                TacticalWarfare.DecalsBulletHoles.init({
                    scene: scene,
                    pbrFactory: pbrFactory
                });
            }

            if (TacticalWarfare.MapExplosivesPickups && typeof TacticalWarfare.MapExplosivesPickups.init === 'function' && !TacticalWarfare.MapExplosivesPickups.initialized) {
                TacticalWarfare.MapExplosivesPickups.init({
                    scene: scene,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: terrainMod,
                    pbrFactory: pbrFactory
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
                    terrain: terrainMod,
                    buildings: bldgMod,
                    inputSystem: inputCtrl,
                    camera: camera
                });
            }

            this._ensureHandsController(scene, camera, weaponCamera);

            if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil.init === 'function' && !TacticalWarfare.BallisticsRecoil.initialized) {
                TacticalWarfare.BallisticsRecoil.init({
                    scene: scene,
                    camera: camera,
                    weaponCamera: weaponCamera,
                    physics: TacticalWarfare.PhysicsCollision,
                    decals: TacticalWarfare.DecalsBulletHoles,
                    handsController: this._handsController
                });
            }

            if (TacticalWarfare.WeaponOptics && typeof TacticalWarfare.WeaponOptics.init === 'function' && !TacticalWarfare.WeaponOptics.initialized) {
                TacticalWarfare.WeaponOptics.init({
                    camera: camera,
                    weaponCamera: weaponCamera
                });
            }

            if (TacticalWarfare.WeaponAnimations && typeof TacticalWarfare.WeaponAnimations.init === 'function' && !TacticalWarfare.WeaponAnimations.initialized) {
                TacticalWarfare.WeaponAnimations.init({
                    handsController: this._handsController
                });
            }

            const weaponEntries = this._getWeaponEntries();
            const selectedWeaponId = this._getSelectedWeaponId('M4A1');
            for (let i = 0; i < weaponEntries.length; i = i + 1) {
                const entry = weaponEntries[i];
                if (typeof entry.mod.init === 'function' && !entry.mod.initialized) {
                    entry.mod.init({
                        scene: scene,
                        camera: weaponCamera,
                        weaponCamera: weaponCamera,
                        handsController: this._handsController,
                        optics: TacticalWarfare.WeaponOptics
                    });
                }
            }

            this._setHandsVisible(showFpWeapons);
            this._applyActiveWeaponVisibility(selectedWeaponId, { hideAll: !showFpWeapons });

            if (TacticalWarfare.AudioFoley && typeof TacticalWarfare.AudioFoley.init === 'function' && !TacticalWarfare.AudioFoley.initialized) {
                TacticalWarfare.AudioFoley.init(opts.audio || {});
            }

            if (TacticalWarfare.HitmarkersVfx && typeof TacticalWarfare.HitmarkersVfx.init === 'function' && !TacticalWarfare.HitmarkersVfx.initialized) {
                TacticalWarfare.HitmarkersVfx.init({
                    scene: scene,
                    camera: camera
                });
            }

            if (TacticalWarfare.EnemySoldierMesh && typeof TacticalWarfare.EnemySoldierMesh.init === 'function' && !TacticalWarfare.EnemySoldierMesh.initialized) {
                TacticalWarfare.EnemySoldierMesh.init({
                    scene: scene
                });
            }

            if (TacticalWarfare.EnemyUpperLowerIK && typeof TacticalWarfare.EnemyUpperLowerIK.init === 'function' && !TacticalWarfare.EnemyUpperLowerIK.initialized) {
                TacticalWarfare.EnemyUpperLowerIK.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh
                });
            }

            if (TacticalWarfare.EnemyWarzoneLocomotion && typeof TacticalWarfare.EnemyWarzoneLocomotion.init === 'function' && !TacticalWarfare.EnemyWarzoneLocomotion.initialized) {
                TacticalWarfare.EnemyWarzoneLocomotion.init({
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: terrainMod,
                    buildings: bldgMod,
                    terrainConfig: terrainConfig,
                    tunnelLayout: tunnelLayout,
                    soldierManager: TacticalWarfare.EnemySoldierMesh
                });
            }

            if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.init === 'function' && !TacticalWarfare.EnemyTacticalAI.initialized) {
                TacticalWarfare.EnemyTacticalAI.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh,
                    locomotion: TacticalWarfare.EnemyWarzoneLocomotion,
                    upperLowerIK: TacticalWarfare.EnemyUpperLowerIK,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: terrainMod,
                    buildings: bldgMod,
                    propsCovers: TacticalWarfare.MapPropsCovers,
                    terrainConfig: terrainConfig,
                    tunnelLayout: tunnelLayout,
                    sampleSpawnPoints: (count, pPos) => this._sampleRandomWarzoneSpawns(count, pPos)
                });
            }

            if (TacticalWarfare.PhysicsCollision && typeof TacticalWarfare.PhysicsCollision.setProviders === 'function') {
                TacticalWarfare.PhysicsCollision.setProviders({
                    getGroundHeight: (x, z, currentY) => this._resolveWalkableGroundY(x, currentY, z),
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
                    terrain: terrainMod,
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
                    terrain: terrainMod,
                    buildings: bldgMod,
                    propsCovers: TacticalWarfare.MapPropsCovers,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrainConfig: terrainConfig,
                    tunnelLayout: tunnelLayout,
                    sampleSpawnPoints: (count, pPos) => this._sampleRandomWarzoneSpawns(count, pPos),
                    mode: opts.mode || 'wave_survival'
                });
            }

            this._bindEvents();
            this.initialized = true;

            if (!showFpWeapons) {
                this._setHandsVisible(false);
                this._setLobby3dActive(true, this._activeWeaponId);
                this._syncLobbyShowcaseAttachments(true);
            } else {
                this._setLobby3dActive(false);
            }

            return this;
        }

        _bindEvents() {
            this._clearEventSubscriptions();
            if (!EventBus) return;

            if (Events.WEAPON_SWITCH) {
                this._unsubscribers.push(EventBus.on(Events.WEAPON_SWITCH, (payload) => {
                    const nextId = (payload && (payload.weaponId || payload.id))
                        || this._getSelectedWeaponId('M4A1');
                    this._lastAmmoCount = null;
                    this._applyActiveWeaponVisibility(nextId);
                    if (this._getCurrentPhase() === 'lobby') {
                        this._setLobby3dActive(true, nextId);
                        this._syncLobbyShowcaseAttachments(true);
                    }
                }));
            }

            if (Events.WEAPON_EQUIPPED) {
                this._unsubscribers.push(EventBus.on(Events.WEAPON_EQUIPPED, (payload) => {
                    const nextId = (payload && (payload.weaponId || payload.id))
                        || this._getSelectedWeaponId('M4A1');
                    this._lastAmmoCount = null;
                    this._applyActiveWeaponVisibility(nextId);
                    if (this._getCurrentPhase() === 'lobby') {
                        this._setLobby3dActive(true, nextId);
                        this._syncLobbyShowcaseAttachments(true);
                    }
                }));
            }

            if (Events.ATTACHMENT_CHANGED) {
                this._unsubscribers.push(EventBus.on(Events.ATTACHMENT_CHANGED, () => {
                    if (this._getCurrentPhase() === 'lobby') {
                        this._syncLobbyShowcaseAttachments(true);
                    }
                }));
            }

            if (Events.LOADOUT_CHANGED) {
                this._unsubscribers.push(EventBus.on(Events.LOADOUT_CHANGED, (payload) => {
                    const nextId = (payload && (payload.weaponId || payload.primaryWeaponId))
                        || this._getSelectedWeaponId('M4A1');
                    this._applyActiveWeaponVisibility(nextId);
                    if (this._getCurrentPhase() === 'lobby') {
                        this._setLobby3dActive(true, nextId);
                        this._syncLobbyShowcaseAttachments(true);
                    }
                }));
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(EventBus.on(Events.STATE_CHANGED, (payload) => {
                    if (!payload) return;
                    if (payload.path === 'world.mapId' || payload.path === 'match.isFiringRange') {
                        this._syncMapForCurrentState(false);
                        if (this._isFiringRangeMode()) {
                            this._keepRangePlayerSafe();
                            clearSoldierManager(TacticalWarfare.EnemySoldierMesh);
                            clearEnemyIKStates();
                            this._legBaselineBySoldier.clear();
                            if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.clearAgents === 'function') {
                                TacticalWarfare.EnemyTacticalAI.clearAgents();
                            }
                        }
                    } else if (
                        payload.path === 'weapon.currentId' ||
                        payload.path === 'loadout.primaryWeaponId' ||
                        payload.path === 'loadout.selectedWeaponId' ||
                        payload.path === 'lobby.selectedWeaponId'
                    ) {
                        const nextId = this._getSelectedWeaponId('M4A1');
                        this._applyActiveWeaponVisibility(nextId);
                        if (this._getCurrentPhase() === 'lobby') {
                            this._setLobby3dActive(true, nextId);
                            this._syncLobbyShowcaseAttachments(true);
                        }
                    } else if (payload.path && payload.path.indexOf('attachments') !== -1) {
                        if (this._getCurrentPhase() === 'lobby') {
                            this._syncLobbyShowcaseAttachments(true);
                        }
                    } else if (payload.path === 'game.phase' || payload.path === 'match.phase') {
                        const phase = this._getCurrentPhase();
                        const inCombat = phase === 'combat';
                        this._setHandsVisible(inCombat);
                        this._applyActiveWeaponVisibility(this._activeWeaponId, { hideAll: !inCombat });
                        this._setLobby3dActive(!inCombat, this._activeWeaponId);
                    }
                }));
            }

            if (Events.WEAPON_FIRE) {
                this._unsubscribers.push(EventBus.on(Events.WEAPON_FIRE, (payload) => {
                    const activeId = (payload && payload.weaponId) || this._activeWeaponId || 'M4A1';
                    const entries = this._getWeaponEntries();
                    for (let i = 0; i < entries.length; i = i + 1) {
                        const e = entries[i];
                        if (e.id === activeId && typeof e.mod.onFire === 'function') {
                            e.mod.onFire(payload);
                        }
                    }
                }));
            }

            if (Events.WEAPON_RELOAD_START) {
                this._unsubscribers.push(EventBus.on(Events.WEAPON_RELOAD_START, (payload) => {
                    const activeId = (payload && payload.weaponId) || this._activeWeaponId || 'M4A1';
                    const entries = this._getWeaponEntries();
                    for (let i = 0; i < entries.length; i = i + 1) {
                        const e = entries[i];
                        if (e.id === activeId && typeof e.mod.onReload === 'function') {
                            e.mod.onReload(payload);
                        }
                    }
                }));
            }

            if (Events.PLAYER_THROW_GRENADE) {
                this._unsubscribers.push(EventBus.on(Events.PLAYER_THROW_GRENADE, () => {
                    this._throwGrenade();
                }));
            }

            if (Events.EXPLOSIVE_DETONATED) {
                this._unsubscribers.push(EventBus.on(Events.EXPLOSIVE_DETONATED, (payload) => {
                    if (!payload) return;
                    const kind = payload.type || payload.grenadeType || payload.kind || '';
                    if (kind === 'flashbang' || kind === 'stun') {
                        this._triggerFlashbangBlindEffect(payload.intensity || 1.0, payload.duration || 3.2);
                    }
                }));
            }

            if (Events.MATCH_START) {
                this._unsubscribers.push(EventBus.on(Events.MATCH_START, (payload) => {
                    const wave = (payload && payload.wave) || 1;
                    const isRange = Boolean(payload && payload.isFiringRange);
                    const mapId = (payload && payload.mapId) || null;
                    if (this._getCurrentPhase() !== 'combat') {
                        this.startCombat(wave, { isFiringRange: isRange, mapId: mapId });
                    }
                }));
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(EventBus.on(Events.GAME_RESET, () => {
                    this._clearGrenades();
                    this._clearFlashbangBlindEffect();
                    clearSoldierManager(TacticalWarfare.EnemySoldierMesh);
                    clearEnemyIKStates();
                    this._legBaselineBySoldier.clear();
                    this._syncMapForCurrentState(true);
                }));
            }

            if (Events.PLAYER_DAMAGED) {
                this._unsubscribers.push(EventBus.on(Events.PLAYER_DAMAGED, () => {
                    if (this._isFiringRangeMode()) {
                        this._keepRangePlayerSafe();
                    }
                }));
            }

            if (Events.PLAYER_DOWNED) {
                this._unsubscribers.push(EventBus.on(Events.PLAYER_DOWNED, () => {
                    if (this._isFiringRangeMode()) {
                        this._keepRangePlayerSafe();
                    }
                }));
            }
        }

        _throwGrenade() {
            const THREE = global.THREE;
            const resolved = this._resolveSceneAndCamera();
            if (!THREE || !resolved.scene || !resolved.camera) return;

            if (GameState && typeof GameState.get === 'function') {
                const count = GameState.get('player.grenades', null);
                if (typeof count === 'number') {
                    if (count <= 0) return;
                    if (typeof GameState.patch === 'function') {
                        GameState.patch('player', { grenades: count - 1 }, true);
                    } else if (typeof GameState.set === 'function') {
                        GameState.set('player.grenades', count - 1, true);
                    }
                }
            }

            const cam = resolved.camera;
            const origin = new THREE.Vector3();
            const dir = new THREE.Vector3();
            cam.getWorldPosition(origin);
            cam.getWorldDirection(dir);
            dir.normalize();

            const geo = new THREE.SphereGeometry(0.085, 10, 10);
            const mat = new THREE.MeshStandardMaterial({
                color: 0x3b4836,
                roughness: 0.55,
                metalness: 0.45
            });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.copy(origin).addScaledVector(dir, 0.55);
            mesh.position.y -= 0.12;
            resolved.scene.add(mesh);

            const speed = 18.5;
            const vel = new THREE.Vector3(
                dir.x * speed,
                dir.y * speed + 3.4,
                dir.z * speed
            );

            this._grenadeCounter += 1;
            this._grenades.push({
                id: 'grenade_' + this._grenadeCounter,
                mesh: mesh,
                geo: geo,
                mat: mat,
                pos: mesh.position,
                vel: vel,
                fuse: 2.6
            });

            if (EventBus && Events.AUDIO_PLAY) {
                EventBus.emit(Events.AUDIO_PLAY, { key: 'grenade_throw', position: { x: origin.x, y: origin.y, z: origin.z } });
            }
        }

        _updateGrenades(dt) {
            if (this._grenades.length === 0) return;
            const resolved = this._resolveSceneAndCamera();
            const scene = resolved.scene;

            for (let i = this._grenades.length - 1; i >= 0; i = i - 1) {
                const g = this._grenades[i];
                g.fuse -= dt;
                g.vel.y -= 9.81 * dt;

                const nextX = g.pos.x + g.vel.x * dt;
                const nextY = g.pos.y + g.vel.y * dt;
                const nextZ = g.pos.z + g.vel.z * dt;

                const groundY = this._resolveWalkableGroundY(nextX, g.pos.y, nextZ) + 0.085;
                if (nextY <= groundY) {
                    g.pos.y = groundY;
                    g.vel.y = Math.abs(g.vel.y) * 0.36;
                    g.vel.x *= 0.68;
                    g.vel.z *= 0.68;
                } else {
                    g.pos.y = nextY;
                }
                g.pos.x = nextX;
                g.pos.z = nextZ;

                g.mesh.rotation.x += 6.0 * dt;
                g.mesh.rotation.z += 4.5 * dt;

                if (g.fuse <= 0) {
                    const detPos = { x: g.pos.x, y: g.pos.y, z: g.pos.z };
                    if (scene && g.mesh) {
                        scene.remove(g.mesh);
                    }
                    if (g.geo) g.geo.dispose();
                    if (g.mat) g.mat.dispose();
                    this._grenades.splice(i, 1);
                    this._detonateGrenade(detPos);
                }
            }
        }

        _detonateGrenade(pos) {
            const radius = 8.5;
            const maxDamage = 135;

            if (TacticalWarfare.HitmarkersVfx && typeof TacticalWarfare.HitmarkersVfx.spawnExplosion === 'function') {
                TacticalWarfare.HitmarkersVfx.spawnExplosion(pos, radius);
            }
            if (EventBus && Events.EXPLOSIVE_DETONATED) {
                EventBus.emit(Events.EXPLOSIVE_DETONATED, {
                    type: 'frag',
                    position: pos,
                    radius: radius,
                    damage: maxDamage
                });
            }

            if (this._isFiringRangeMode()) {
                return;
            }

            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (meshMgr && typeof meshMgr.getAllSoldiers === 'function') {
                const soldiers = meshMgr.getAllSoldiers();
                for (let i = 0; i < soldiers.length; i = i + 1) {
                    const s = soldiers[i];
                    if (!s || !s.alive) continue;
                    const sPos = this._resolveEntityPos(s);
                    if (!sPos) continue;
                    const dist = Math.hypot(sPos.x - pos.x, sPos.y - pos.y, sPos.z - pos.z);
                    if (dist <= radius) {
                        const falloff = 1 - (dist / radius);
                        const dmg = Math.round(maxDamage * Math.max(0.15, falloff));
                        if (typeof s.applyDamage === 'function') {
                            s.applyDamage(dmg, { source: 'grenade', hitZone: 'torso', position: pos });
                        } else if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.damageEnemy === 'function') {
                            TacticalWarfare.EnemyTacticalAI.damageEnemy(s.id, dmg, { source: 'grenade' });
                        }
                    }
                }
            }
        }

        _clearGrenades() {
            const resolved = this._resolveSceneAndCamera();
            const scene = resolved.scene;
            for (let i = 0; i < this._grenades.length; i = i + 1) {
                const g = this._grenades[i];
                if (scene && g.mesh) scene.remove(g.mesh);
                if (g.geo) g.geo.dispose();
                if (g.mat) g.mat.dispose();
            }
            this._grenades.length = 0;
        }

        startCombat(waveNumber, opts) {
            const cfg = opts || {};
            const isFiringRange = Boolean(cfg.isFiringRange);
            const rawMapId = cfg.mapId
                || (isFiringRange
                    ? 'firing_range'
                    : (GameState && typeof GameState.get === 'function'
                        ? GameState.get('world.mapId', DEFAULT_WARZONE_MAP_ID)
                        : DEFAULT_WARZONE_MAP_ID));
            const mapId = isFiringRange ? 'firing_range' : this._normalizeMapId(rawMapId);

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('world', { mapId: mapId }, true);
                GameState.patch('match', { isFiringRange: isFiringRange }, true);
            }

            this._syncMapForCurrentState(true);
            this._setGamePhase('combat');
            this._setLobby3dActive(false);
            this.paused = false;
            this._clearGrenades();
            this._clearFlashbangBlindEffect();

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
            this._ensureHandsController(resolvedView.scene, resolvedView.camera, resolvedView.weaponCamera);
            this._setHandsVisible(true);

            const activeId = (TacticalWarfare.BallisticsRecoil && TacticalWarfare.BallisticsRecoil.activeWeaponId)
                || this._getSelectedWeaponId('M4A1');
            this._applyActiveWeaponVisibility(activeId);

            const bldgMod = TacticalWarfare.MapBuildings;
            const preferredSpawn = (bldgMod && typeof bldgMod.getPlayerSpawnPoint === 'function')
                ? bldgMod.getPlayerSpawnPoint()
                : null;

            if (TacticalWarfare.PlayerMovement) {
                if (typeof TacticalWarfare.PlayerMovement.resetToSpawn === 'function') {
                    TacticalWarfare.PlayerMovement.resetToSpawn(preferredSpawn);
                } else if (preferredSpawn && TacticalWarfare.PlayerMovement.position) {
                    TacticalWarfare.PlayerMovement.position.x = preferredSpawn.x;
                    TacticalWarfare.PlayerMovement.position.y = preferredSpawn.y;
                    TacticalWarfare.PlayerMovement.position.z = preferredSpawn.z;
                }
            }

            if (TacticalWarfare.EnemySoldierMesh && typeof TacticalWarfare.EnemySoldierMesh.init === 'function' && !TacticalWarfare.EnemySoldierMesh.initialized) {
                TacticalWarfare.EnemySoldierMesh.init({ scene: resolvedView.scene });
            }

            if (TacticalWarfare.EnemyUpperLowerIK && typeof TacticalWarfare.EnemyUpperLowerIK.init === 'function') {
                TacticalWarfare.EnemyUpperLowerIK.init({
                    soldierManager: TacticalWarfare.EnemySoldierMesh
                });
            }

            if (TacticalWarfare.EnemyTacticalAI) {
                if (!TacticalWarfare.EnemyTacticalAI.upperLowerIK && TacticalWarfare.EnemyUpperLowerIK) {
                    TacticalWarfare.EnemyTacticalAI.upperLowerIK = TacticalWarfare.EnemyUpperLowerIK;
                }
                if (!TacticalWarfare.EnemyTacticalAI.physics && TacticalWarfare.PhysicsCollision) {
                    TacticalWarfare.EnemyTacticalAI.physics = TacticalWarfare.PhysicsCollision;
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
                const playerPos = (TacticalWarfare.PlayerMovement && TacticalWarfare.PlayerMovement.position) || preferredSpawn || { x: 0, y: 0, z: 108 };
                const randomSpawns = this._sampleRandomWarzoneSpawns(24, playerPos);
                if (typeof TacticalWarfare.GameModeManager.setSpawnPoints === 'function') {
                    TacticalWarfare.GameModeManager.setSpawnPoints(randomSpawns);
                }
                TacticalWarfare.GameModeManager.startMatch(waveNumber || 1, {
                    spawnPoints: randomSpawns,
                    sampleSpawnPoints: (count, pPos) => this._sampleRandomWarzoneSpawns(count, pPos || playerPos)
                });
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

            if (TacticalWarfare.WeaponOptics && typeof TacticalWarfare.WeaponOptics.reset === 'function') {
                TacticalWarfare.WeaponOptics.reset();
            }

            if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil._resetRuntimeFlags === 'function') {
                TacticalWarfare.BallisticsRecoil._resetRuntimeFlags();
            }

            this._clearGrenades();
            this._clearFlashbangBlindEffect();
            clearSoldierManager(TacticalWarfare.EnemySoldierMesh);
            clearEnemyIKStates();
            this._legBaselineBySoldier.clear();

            if (TacticalWarfare.EnemyTacticalAI && typeof TacticalWarfare.EnemyTacticalAI.clearAgents === 'function') {
                TacticalWarfare.EnemyTacticalAI.clearAgents();
            }

            if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.stopMatch === 'function') {
                TacticalWarfare.GameModeManager.stopMatch();
            }

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('match', { isFiringRange: false }, true);
                GameState.patch('world', { mapId: DEFAULT_WARZONE_MAP_ID }, true);
            }

            this._syncMapForCurrentState(false);

            const inputCtrl = this._getInputController();
            if (inputCtrl) {
                if (typeof inputCtrl.exitPointerLock === 'function') {
                    inputCtrl.exitPointerLock();
                } else if (typeof document !== 'undefined' && document.pointerLockElement && document.exitPointerLock) {
                    document.exitPointerLock();
                }
                if (typeof inputCtrl.setTouchUIVisible === 'function') {
                    inputCtrl.setTouchUIVisible(false);
                }
                if (typeof inputCtrl.setEnabled === 'function') {
                    inputCtrl.setEnabled(false);
                } else {
                    inputCtrl.enabled = false;
                }
            }

            const selectedId = this._getSelectedWeaponId('M4A1');
            this._setGamePhase('lobby');
            this.paused = false;
            this._setHandsVisible(false);
            this._applyActiveWeaponVisibility(selectedId, { hideAll: true });
            this._setLobby3dActive(true, selectedId);
            this._syncLobbyShowcaseAttachments(true);

            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.setVisible === 'function') {
                TacticalWarfare.UiCombatHud.setVisible(false);
            }
        }

        startLoop() {
            if (this.running) return this;
            if (!this.initialized) {
                this.init();
            }
            this.running = true;
            this._lastTimeMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

            const tick = (nowMs) => {
                if (!this.running) return;
                const currentMs = typeof nowMs === 'number'
                    ? nowMs
                    : (typeof performance !== 'undefined' ? performance.now() : Date.now());
                const rawDt = (currentMs - this._lastTimeMs) * 0.001;
                this._lastTimeMs = currentMs;
                const dt = clamp(rawDt > 0 ? rawDt : (1 / 60), 1 / 240, 0.05);

                this.step(dt);

                if (typeof requestAnimationFrame === 'function') {
                    this._rafId = requestAnimationFrame(tick);
                } else {
                    this._rafId = setTimeout(() => tick(Date.now()), 16);
                }
            };

            if (typeof requestAnimationFrame === 'function') {
                this._rafId = requestAnimationFrame(tick);
            } else {
                this._rafId = setTimeout(() => tick(Date.now()), 16);
            }
            return this;
        }

        stopLoop() {
            this.running = false;
            if (this._rafId !== null) {
                if (typeof cancelAnimationFrame === 'function') {
                    cancelAnimationFrame(this._rafId);
                } else {
                    clearTimeout(this._rafId);
                }
                this._rafId = null;
            }
        }

        setPaused(paused) {
            this.paused = Boolean(paused);
        }

        step(deltaTime) {
            const dt = clamp(typeof deltaTime === 'number' && !Number.isNaN(deltaTime) ? deltaTime : (1 / 60), 1 / 240, 0.05);
            this._elapsedTime += dt;
            this._frameCount += 1;

            const phase = this._getCurrentPhase();
            const isCombat = phase === 'combat';
            const isFiringRange = this._isFiringRangeMode();

            if (isFiringRange) {
                this._keepRangePlayerSafe();
            }

            const desiredId = this._getSelectedWeaponId('M4A1');
            if (desiredId !== this._activeWeaponId) {
                this._applyActiveWeaponVisibility(desiredId, { hideAll: !isCombat });
                if (!isCombat) {
                    this._setLobby3dActive(true, desiredId);
                    this._syncLobbyShowcaseAttachments(true);
                }
            }

            if (this._handsVisible !== isCombat) {
                this._setHandsVisible(isCombat);
                this._applyActiveWeaponVisibility(this._activeWeaponId, { hideAll: !isCombat });
            }

            const inputCtrl = this._getInputController();
            const inputState = (inputCtrl && typeof inputCtrl.update === 'function')
                ? inputCtrl.update(dt)
                : ((inputCtrl && inputCtrl.state) || {});

            if (this.paused || !isCombat) {
                if (!isCombat) {
                    this._setLobby3dActive(true);
                    if (TacticalWarfare.UiLobby3d && typeof TacticalWarfare.UiLobby3d.update === 'function') {
                        TacticalWarfare.UiLobby3d.update(dt, this._elapsedTime);
                    }
                }
                const atmosIdle = TacticalWarfare.AtmosphereLighting || TacticalWarfare.LightingAtmosphere || null;
                if (atmosIdle && typeof atmosIdle.update === 'function') {
                    atmosIdle.update(dt, null);
                }
                if (TacticalWarfare.RendererCore && typeof TacticalWarfare.RendererCore.render === 'function') {
                    TacticalWarfare.RendererCore.render(dt);
                }
                return;
            }

            let moveRes = null;
            if (TacticalWarfare.PlayerMovement && typeof TacticalWarfare.PlayerMovement.update === 'function') {
                moveRes = TacticalWarfare.PlayerMovement.update(dt, inputState);
            }

            const pm = TacticalWarfare.PlayerMovement;
            const playerPos = (moveRes && moveRes.position) || (pm && pm.position) || { x: 0, y: 0, z: 0 };
            const playerVel = (pm && pm.velocity) || { x: 0, y: 0, z: 0 };
            const playerSpeed = Math.hypot(playerVel.x || 0, playerVel.z || 0);
            const isMoving = playerSpeed > 0.12;
            const isCrouching = Boolean((moveRes && moveRes.isCrouching) || (pm && pm.isCrouching));
            const isSprinting = Boolean(
                ((moveRes && moveRes.isSprinting) || (pm && pm.isSprinting) || (inputState && inputState.sprint))
                && isMoving && !isCrouching
            );
            const isAiming = Boolean(inputState && (inputState.aim || inputState.ads || inputState.rightMouse));

            this._syncPlayerMovementState(moveRes, isSprinting, null, dt);

            const atmosMod = TacticalWarfare.AtmosphereLighting || TacticalWarfare.LightingAtmosphere || null;
            if (atmosMod && typeof atmosMod.update === 'function') {
                atmosMod.update(dt, playerPos);
            }

            if (TacticalWarfare.MapTerrainGround && typeof TacticalWarfare.MapTerrainGround.update === 'function') {
                TacticalWarfare.MapTerrainGround.update(dt, playerPos);
            }
            if (TacticalWarfare.MapBuildings && typeof TacticalWarfare.MapBuildings.update === 'function') {
                TacticalWarfare.MapBuildings.update(dt, playerPos);
            }
            if (TacticalWarfare.MapPropsCovers && typeof TacticalWarfare.MapPropsCovers.update === 'function') {
                TacticalWarfare.MapPropsCovers.update(dt, playerPos);
            }
            if (TacticalWarfare.MapExplosivesPickups && typeof TacticalWarfare.MapExplosivesPickups.update === 'function') {
                TacticalWarfare.MapExplosivesPickups.update(dt, playerPos);
            }

            if (TacticalWarfare.WeaponOptics && typeof TacticalWarfare.WeaponOptics.update === 'function') {
                TacticalWarfare.WeaponOptics.update(dt, {
                    isAiming: isAiming,
                    weaponId: this._activeWeaponId,
                    isSprinting: isSprinting
                });
            }

            if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil.update === 'function') {
                TacticalWarfare.BallisticsRecoil.update(dt, {
                    input: inputState,
                    isAiming: isAiming,
                    isSprinting: isSprinting,
                    isCrouching: isCrouching,
                    isMoving: isMoving,
                    playerPosition: playerPos
                });
            }

            this._checkWarzoneQuickSwitchToX16();

            const scopeActive = isSniperScopeActive(TacticalWarfare.WeaponOptics, this._activeWeaponId, isAiming);
            if (this._handsController && this._handsController.rootGroup) {
                this._handsController.rootGroup.visible = this._handsVisible && !scopeActive;
            }

            if (this._handsController && typeof this._handsController.update === 'function') {
                this._handsController.update(dt, {
                    isMoving: isMoving,
                    isSprinting: isSprinting,
                    isAiming: isAiming,
                    isCrouching: isCrouching,
                    moveSpeed: playerSpeed,
                    weaponId: this._activeWeaponId
                });
            }

            if (TacticalWarfare.WeaponAnimations && typeof TacticalWarfare.WeaponAnimations.update === 'function') {
                TacticalWarfare.WeaponAnimations.update(dt, {
                    isMoving: isMoving,
                    isSprinting: isSprinting,
                    isAiming: isAiming,
                    isCrouching: isCrouching,
                    moveSpeed: playerSpeed,
                    weaponId: this._activeWeaponId
                });
            }

            const weaponEntries = this._getWeaponEntries();
            for (let i = 0; i < weaponEntries.length; i = i + 1) {
                const entry = weaponEntries[i];
                if (typeof entry.mod.update === 'function') {
                    entry.mod.update(dt, {
                        isActive: entry.id === this._activeWeaponId,
                        isAiming: isAiming,
                        isSprinting: isSprinting,
                        isMoving: isMoving
                    });
                }
            }

            this._updateGrenades(dt);
            this._updateFlashbangBlindEffect(dt);

            const playerCtx = {
                position: playerPos,
                velocity: playerVel,
                isCrouching: isCrouching,
                isSprinting: isSprinting,
                isFiringRange: isFiringRange
            };

            if (!isFiringRange) {
                this._updateEnemySimulation(dt, playerCtx, moveRes);
                this._updateEnemyUpperLowerIK(dt, playerCtx);
            } else {
                this._resolveCharacterEntityCollisions(moveRes);
            }

            if (TacticalWarfare.RagdollPhysics && typeof TacticalWarfare.RagdollPhysics.update === 'function') {
                TacticalWarfare.RagdollPhysics.update(dt);
            }

            if (TacticalWarfare.DecalsBulletHoles && typeof TacticalWarfare.DecalsBulletHoles.update === 'function') {
                TacticalWarfare.DecalsBulletHoles.update(dt);
            }

            if (TacticalWarfare.HitmarkersVfx && typeof TacticalWarfare.HitmarkersVfx.update === 'function') {
                TacticalWarfare.HitmarkersVfx.update(dt);
            }

            if (!isFiringRange && TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.update === 'function') {
                TacticalWarfare.GameModeManager.update(dt, playerCtx);
            }

            if (TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.update === 'function') {
                TacticalWarfare.UiCombatHud.update(dt);
            }

            if (TacticalWarfare.UiKillfeedScore && typeof TacticalWarfare.UiKillfeedScore.update === 'function') {
                TacticalWarfare.UiKillfeedScore.update(dt);
            }

            if (TacticalWarfare.AudioFoley && typeof TacticalWarfare.AudioFoley.update === 'function') {
                TacticalWarfare.AudioFoley.update(dt, playerCtx);
            }

            if (TacticalWarfare.RendererCore && typeof TacticalWarfare.RendererCore.render === 'function') {
                TacticalWarfare.RendererCore.render(dt);
            }
        }

        dispose() {
            this.stopLoop();
            this._clearEventSubscriptions();
            this._clearGrenades();
            this._clearFlashbangBlindEffect();
            if (this._flashbangOverlayEl && this._flashbangOverlayEl.parentNode) {
                this._flashbangOverlayEl.parentNode.removeChild(this._flashbangOverlayEl);
                this._flashbangOverlayEl = null;
            }
            this._legBaselineBySoldier.clear();
            this.initialized = false;
        }
    }

    const mainBootstrap = new MainBootstrap();
    TacticalWarfare.MainBootstrap = mainBootstrap;
    TacticalWarfare.MainBootstrapClass = MainBootstrap;

    if (typeof TacticalWarfare.registerModule === 'function') {
        TacticalWarfare.registerModule('37_main_bootstrap', mainBootstrap);
    }

    if (typeof window !== 'undefined') {
        const autoBoot = () => {
            if (window.TACTICAL_WARFARE_NO_AUTOBOOT) return;
            if (!mainBootstrap.initialized) {
                mainBootstrap.init();
            }
            if (!mainBootstrap.running) {
                mainBootstrap.startLoop();
            }
        };

        if (typeof document !== 'undefined' && document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', autoBoot, { once: true });
        } else {
            setTimeout(autoBoot, 0);
        }
    }
})(typeof window !== 'undefined' ? window : globalThis);

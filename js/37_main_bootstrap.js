/**
 * ============================================================================
 * 37_main_bootstrap.js
 * 主啟動引導與全系統幀循環協調器（Main Bootstrap & Runtime Coordinator）
 * ============================================================================
 * 職責：
 * 1. 依序初始化渲染核心、07 程序化 PBR 材質工廠、光影霧效、物理碰撞、09 五張原創緊湊戰術地圖與 10 五圖建築結構系統
 * 2. 完整對接 09_map_terrain_ground.js 與 10_map_buildings.js 五張原創戰術地圖
 *    （firing_range / zero_degree_server_vault / pier_24_rain_terminal / midnight_broadcast_studio / outpost_lone_wolf）
 *    與原點對齊（0 ~ width / depth）10×10m 戰術網格座標系
 * 3. 對接 09 多層樓板高度（getSurfaceHeightAt）與 10 可行走建築表面高度查詢（getWalkableSurfaceHeightAt）、
 *    2D 空間雜湊射線與局部碰撞檢索（raycast / queryCollidersNear）及室內／遮蔽空間判定（isInsideBuilding）
 * 4. 提供五張戰術地圖分區出生點採樣（getEnemySpawnCandidates / getPlayBounds）與 AABB 避障驗證，協調 AI、IK 與主循環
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

    // 與最新 09_map_terrain_ground.js 及 10_map_buildings.js 完全對齊的五張原創緊湊戰術地圖規格（原點 0,0,0 ~ width,0,depth）
    const DEFAULT_TACTICAL_MAP_ID = 'warzone_urban_ruins';
    const DEFAULT_FIRING_RANGE_MAP_ID = 'firing_range';
    const DEFAULT_WARZONE_MAP_ID = DEFAULT_TACTICAL_MAP_ID;
    const PROCEDURAL_BATTLEFIELD_MAP_ID = DEFAULT_TACTICAL_MAP_ID;
    const MAX_TACTICAL_MAP_SPAN = 130;
    const WORLD_MIN_Y = -10;
    const WORLD_MAX_Y = 80;

    const TACTICAL_MAP_IDS = Object.freeze([
        'warzone_urban_ruins',
        'firing_range',
        'zero_degree_server_vault',
        'pier_24_rain_terminal',
        'midnight_broadcast_studio',
        'outpost_lone_wolf'
    ]);

    const COMPACT_MAP_CATALOG_FALLBACK = Object.freeze({
        warzone_urban_ruins: {
            id: 'warzone_urban_ruins',
            codeName: 'WARZONE_URBAN_RUINS',
            title: '戰火廢墟城鎮：斷垣殘壁街區',
            width: 110.0,
            depth: 110.0,
            gridCols: 11,
            gridRows: 11,
            blockSize: 10.0,
            ceilingHeight: 16.0,
            indoor: false,
            elevatedLevels: [0.0, 3.6, 7.2],
            defaultDistrict: 'ruins_main_avenue',
            districts: ['ruins_main_avenue', 'ruins_collapsed_apartment', 'ruins_bombed_plaza'],
            playerSpawn: { x: 55.0, y: 0.0, z: 10.0, yaw: Math.PI }
        },
        firing_range: {
        firing_range: {
            id: 'firing_range',
            codeName: 'BLACK_OPS_TACTICAL_RANGE',
            title: '黑色行動戰術評估靶場',
            width: 60.0,
            depth: 80.0,
            gridCols: 6,
            gridRows: 8,
            blockSize: 10.0,
            ceilingHeight: 7.2,
            indoor: false,
            elevatedLevels: [0.0, 3.2],
            defaultDistrict: 'range_shooting_gallery',
            districts: ['range_shooting_gallery', 'range_killhouse_cqb', 'range_control_bunker'],
            playerSpawn: { x: 10.0, y: 0.0, z: 6.0, yaw: Math.PI }
        },
        zero_degree_server_vault: {
            id: 'zero_degree_server_vault',
            codeName: 'ZERO_DEGREE_SERVER_VAULT',
            title: '極地數據中心：零度伺服器機房',
            width: 100.0,
            depth: 100.0,
            gridCols: 10,
            gridRows: 10,
            blockSize: 10.0,
            ceilingHeight: 7.2,
            indoor: true,
            elevatedLevels: [0.0, 3.6],
            defaultDistrict: 'vault_mainframe_aisles',
            districts: ['vault_mainframe_aisles', 'vault_catwalk_overpass', 'vault_cryo_plant'],
            playerSpawn: { x: 50.0, y: 0.0, z: 6.0, yaw: Math.PI }
        },
        pier_24_rain_terminal: {
            id: 'pier_24_rain_terminal',
            codeName: 'PIER_24_RAIN_TERMINAL',
            title: '暴雨貨運站：24號高架月台',
            width: 120.0,
            depth: 90.0,
            gridCols: 12,
            gridRows: 9,
            blockSize: 10.0,
            ceilingHeight: 14.0,
            indoor: false,
            elevatedLevels: [0.0, 1.2, 3.6],
            defaultDistrict: 'pier_container_yard',
            districts: ['pier_elevated_platform', 'pier_container_yard', 'pier_customs_warehouse'],
            playerSpawn: { x: 6.0, y: 0.0, z: 45.0, yaw: -Math.PI * 0.5 }
        },
        midnight_broadcast_studio: {
            id: 'midnight_broadcast_studio',
            codeName: 'MIDNIGHT_BROADCAST_STUDIO',
            title: '廢棄電視台演播廳：午夜頻道',
            width: 110.0,
            depth: 110.0,
            gridCols: 11,
            gridRows: 11,
            blockSize: 10.0,
            ceilingHeight: 7.2,
            indoor: true,
            elevatedLevels: [0.0, 3.6],
            defaultDistrict: 'studio_soundstage_main',
            districts: ['studio_soundstage_main', 'studio_control_gallery', 'studio_backstage_corridor'],
            playerSpawn: { x: 55.0, y: 0.0, z: 12.0, yaw: Math.PI }
        },
        outpost_lone_wolf: {
            id: 'outpost_lone_wolf',
            codeName: 'OUTPOST_LONE_WOLF',
            title: '沙漠前線雷達哨站：孤狼陣地',
            width: 130.0,
            depth: 130.0,
            gridCols: 13,
            gridRows: 13,
            blockSize: 10.0,
            ceilingHeight: 16.0,
            indoor: false,
            elevatedLevels: [0.0, 3.6, 7.2],
            defaultDistrict: 'outpost_trench_perimeter',
            districts: ['outpost_radar_tower', 'outpost_trench_perimeter', 'outpost_comm_bunker'],
            playerSpawn: { x: 65.0, y: 0.0, z: 8.0, yaw: Math.PI }
        }
    });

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
        return mapId === 'warzone_urban_ruins'
            || mapId === 'zero_degree_server_vault'
            || mapId === 'pier_24_rain_terminal'
            || mapId === 'midnight_broadcast_studio'
            || mapId === 'outpost_lone_wolf';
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
        if (isCrouching) return 1.75;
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

            // 與 27_enemy_upper_lower_ik.js 關節夾限完全對齊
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

    class MainBootstrap {
        constructor() {
            this.initialized = false;
            this.running = false;
            this.paused = false;
            this.scene = null;

            this._rafId = null;
            this._lastTimeMs = 0;
            this._unsubscribers = [];

            this._activeWeaponId = 'M4A1';
            this._lastOpticId = null;
            this._lastLaserId = null;
            this._isAiming = false;
            this._baseFov = null;
            this._grenadeCooldown = 0;
            this._activeGrenades = [];
            this._grenadeGroup = null;
            this._spearPhase = 0;
            this._smoothSpeedRatio = 0;
            this._lastPrimaryAmmo = null;
            this._legBaselineBySoldier = new Map();

            // 敵軍閃光彈致盲覆蓋層與無線電播報狀態
            this._flashbangOverlayEl = null;
            this._flashbangTimer = 0;
            this._flashbangDuration = 0;
            this._flashbangPeakAlpha = 0;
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
            const architectConstraints = (pbrFactory && typeof pbrFactory.getArchitectConstraints === 'function')
                ? pbrFactory.getArchitectConstraints()
                : ((regMod && regMod.ARCHITECT_CONSTRAINTS) || null);
            const zonePalettes = (pbrFactory && pbrFactory.ZONE_PBR_PALETTES)
                || (regMod && regMod.ZONE_PBR_PALETTES)
                || (pbrFactory && pbrFactory.MAP_PBR_PALETTES)
                || (regMod && regMod.MAP_PBR_PALETTES)
                || null;
            return {
                pbrFactory: pbrFactory,
                textureFactory: pbrFactory,
                architectConstraints: architectConstraints,
                zonePalettes: zonePalettes
            };
        }

        _getTerrainModuleExport() {
            return (typeof TacticalWarfare.getModule === 'function'
                ? TacticalWarfare.getModule('09_map_terrain_ground')
                : (TacticalWarfare.modules && TacticalWarfare.modules['09_map_terrain_ground'])) || null;
        }

        _getBuildingModuleExport() {
            return (typeof TacticalWarfare.getModule === 'function'
                ? TacticalWarfare.getModule('10_map_buildings')
                : (TacticalWarfare.modules && TacticalWarfare.modules['10_map_buildings'])) || null;
        }

        _resolveArchitectConstraints(pbrCtx) {
            const bldgMod = TacticalWarfare.MapBuildings;
            const bldgRegMod = this._getBuildingModuleExport();
            const terrainMod = TacticalWarfare.MapTerrainGround;
            const terrainRegMod = this._getTerrainModuleExport();

            return (bldgMod && typeof bldgMod.getArchitectConstraints === 'function' ? bldgMod.getArchitectConstraints() : null)
                || (bldgRegMod && (bldgRegMod.BUILDING_ARCHITECT_CONSTRAINTS || bldgRegMod.ARCHITECT_CONSTRAINTS))
                || (terrainMod && typeof terrainMod.getArchitectConstraints === 'function' ? terrainMod.getArchitectConstraints() : null)
                || (terrainRegMod && terrainRegMod.ARCHITECT_CONSTRAINTS)
                || (pbrCtx && pbrCtx.architectConstraints)
                || null;
        }

        _resolveBuildingBlueprints() {
            const bldgMod = TacticalWarfare.MapBuildings;
            const bldgRegMod = this._getBuildingModuleExport();
            return (bldgMod && typeof bldgMod.getMapBuildingBlueprints === 'function' ? bldgMod.getMapBuildingBlueprints() : null)
                || (bldgMod && (bldgMod.MAP_BUILDING_BLUEPRINTS || bldgMod.MAP_CATALOG))
                || (bldgRegMod && (bldgRegMod.MAP_BUILDING_BLUEPRINTS || bldgRegMod.MAP_CATALOG))
                || null;
        }

        _getActiveMapSpec(mapId) {
            const resolvedId = this._normalizeMapId(mapId);
            const fallbackSpec = COMPACT_MAP_CATALOG_FALLBACK[resolvedId] || COMPACT_MAP_CATALOG_FALLBACK[DEFAULT_FIRING_RANGE_MAP_ID];
            const groundMod = TacticalWarfare.MapTerrainGround;
            if (groundMod && typeof groundMod.getMapSpec === 'function') {
                const spec = groundMod.getMapSpec(resolvedId);
                if (spec && typeof spec.width === 'number' && typeof spec.depth === 'number') {
                    return Object.assign({}, fallbackSpec, spec);
                }
            }
            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod && typeof bldgMod.getMapSpec === 'function') {
                const bSpec = bldgMod.getMapSpec(resolvedId);
                if (bSpec && typeof bSpec.width === 'number' && typeof bSpec.depth === 'number') {
                    return Object.assign({}, fallbackSpec, bSpec);
                }
            }
            const regMod = this._getTerrainModuleExport();
            if (regMod && regMod.MAP_CATALOG && regMod.MAP_CATALOG[resolvedId]) {
                return Object.assign({}, fallbackSpec, regMod.MAP_CATALOG[resolvedId]);
            }
            const bldgRegMod = this._getBuildingModuleExport();
            if (bldgRegMod && bldgRegMod.MAP_CATALOG && bldgRegMod.MAP_CATALOG[resolvedId]) {
                return Object.assign({}, fallbackSpec, bldgRegMod.MAP_CATALOG[resolvedId]);
            }
            return fallbackSpec;
        }

        /**
         * 統一地圖 ID 正規化（完全對齊 09_map_terrain_ground.js 與 10_map_buildings.js 五張原創戰術地圖與別名）
         */
        _normalizeMapId(rawMapId) {
            const key = String(rawMapId || '').trim().toLowerCase();
            if (!key && this._isFiringRangeMode()) {
                return DEFAULT_FIRING_RANGE_MAP_ID;
            }
            const regMod = this._getTerrainModuleExport();
            if (regMod && typeof regMod.normalizeMapId === 'function') {
                return regMod.normalizeMapId(key || (this._isFiringRangeMode() ? DEFAULT_FIRING_RANGE_MAP_ID : DEFAULT_TACTICAL_MAP_ID));
            }
            const bldgRegMod = this._getBuildingModuleExport();
            if (bldgRegMod && typeof bldgRegMod.normalizeMapId === 'function') {
                return bldgRegMod.normalizeMapId(key || (this._isFiringRangeMode() ? DEFAULT_FIRING_RANGE_MAP_ID : DEFAULT_TACTICAL_MAP_ID));
            }
            if (!key) {
                const terrainMod = TacticalWarfare.MapTerrainGround;
                const bldgMod = TacticalWarfare.MapBuildings;
                return (terrainMod && terrainMod.currentMapId)
                    || (bldgMod && bldgMod.currentMapId)
                    || DEFAULT_TACTICAL_MAP_ID;
            }
            if (key === 'warzone_urban_ruins' || key === 'urban_ruins' || key === 'warzone_ruins' || key === 'warzone_ruined_street' || key === 'modern_warfare_ruins') {
                return 'warzone_urban_ruins';
            }
            if (key === 'firing_range' || key === 'black_ops_tactical_range' || key === 'range') {
                return 'firing_range';
            }
            if (key === 'zero_degree_server_vault' || key === 'tactical_depot' || key === 'server_vault' || key === 'zero_degree') {
                return 'zero_degree_server_vault';
            }
            if (key === 'pier_24_rain_terminal' || key === 'pier_24' || key === 'rain_terminal' || key === 'pier24') {
                return 'pier_24_rain_terminal';
            }
            if (key === 'midnight_broadcast_studio' || key === 'broadcast_studio' || key === 'midnight_channel' || key === 'studio') {
                return 'midnight_broadcast_studio';
            }
            if (key === 'outpost_lone_wolf' || key === 'outpost_ridge' || key === 'lone_wolf' || key === 'outpost') {
                return 'outpost_lone_wolf';
            }
            return DEFAULT_FIRING_RANGE_MAP_ID;
        }

        _isSameMapGroup(currentId, targetId) {
            return this._normalizeMapId(currentId) === this._normalizeMapId(targetId);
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

        _triggerFlashbangBlindEffect(intensity, duration) {
            const clampedIntensity = clamp(typeof intensity === 'number' ? intensity : 0.85, 0.1, 1.0);
            const dur = clamp(typeof duration === 'number' ? duration : 2.2, 0.5, 4.0);
            this._flashbangPeakAlpha = clamp(clampedIntensity * 0.94, 0.2, 0.96);
            this._flashbangDuration = dur;
            this._flashbangTimer = dur;

            if (typeof document !== 'undefined' && document.body) {
                if (!this._flashbangOverlayEl) {
                    const el = document.createElement('div');
                    el.id = 'tw-flashbang-blind-overlay';
                    el.style.position = 'fixed';
                    el.style.inset = '0';
                    el.style.pointerEvents = 'none';
                    el.style.zIndex = '9998';
                    el.style.backgroundColor = '#ffffff';
                    el.style.opacity = '0';
                    el.style.transition = 'opacity 0.04s linear';
                    document.body.appendChild(el);
                    this._flashbangOverlayEl = el;
                }
                this._flashbangOverlayEl.style.opacity = String(this._flashbangPeakAlpha.toFixed(3));
            }
        }

        _updateFlashbangBlindEffect(dt) {
            if (this._flashbangTimer <= 0) return;
            this._flashbangTimer = Math.max(0, this._flashbangTimer - dt);
            if (!this._flashbangOverlayEl) return;

            if (this._flashbangTimer <= 0) {
                this._flashbangOverlayEl.style.opacity = '0';
                return;
            }
            const norm = clamp(this._flashbangTimer / Math.max(0.1, this._flashbangDuration), 0, 1);
            const alpha = norm > 0.55
                ? this._flashbangPeakAlpha
                : this._flashbangPeakAlpha * Math.pow(norm / 0.55, 1.45);
            this._flashbangOverlayEl.style.opacity = String(clamp(alpha, 0, 0.96).toFixed(3));
        }

        _clearFlashbangBlindEffect() {
            this._flashbangTimer = 0;
            this._flashbangDuration = 0;
            this._flashbangPeakAlpha = 0;
            if (this._flashbangOverlayEl) {
                this._flashbangOverlayEl.style.opacity = '0';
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

        /**
         * 五張戰術地圖室內與遮蔽頂棚環境判定（對接 10_map_buildings.js 與 09_map_terrain_ground.js）：
         * 取代舊版巨型地圖隧道檢測，精準判斷實體是否位於室內機房、演播廳、海關倉庫、靶場殺戮屋或地堡內部
         */
        _isEntityInIndoorZone(x, y, z) {
            const safeY = typeof y === 'number' && !Number.isNaN(y) ? y : 0.0;
            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod) {
                if (typeof bldgMod.isInsideBuilding === 'function') {
                    return Boolean(bldgMod.isInsideBuilding(x, safeY, z));
                }
                if (typeof bldgMod.isIndoorAt === 'function') {
                    return Boolean(bldgMod.isIndoorAt(x, safeY, z));
                }
                if (typeof bldgMod.isUnderRoof === 'function') {
                    return Boolean(bldgMod.isUnderRoof(x, safeY, z));
                }
            }
            const groundMod = TacticalWarfare.MapTerrainGround;
            if (groundMod && typeof groundMod.isIndoorAt === 'function') {
                return Boolean(groundMod.isIndoorAt(x, safeY, z));
            }
            const spec = this._getActiveMapSpec(null);
            if (spec && spec.indoor) {
                return x >= 0 && x <= spec.width && z >= 0 && z <= spec.depth;
            }
            if (spec && spec.id === 'firing_range') {
                return z >= 30.0 && z <= 66.0;
            }
            if (spec && spec.id === 'pier_24_rain_terminal') {
                return x >= 72.0;
            }
            if (spec && spec.id === 'outpost_lone_wolf') {
                return z >= 88.0;
            }
            return false;
        }

        /**
         * 多層立體高度查詢（對接最新 09_map_terrain_ground.js 與 10_map_buildings.js）：
         * 1. 查詢 09 地坪與基礎月台（24號高架月台 1.2m）高度
         * 2. 查詢 10 建築多層樓板、懸空天橋（3.6m）、導播控制室（3.6m）、雷達站平台（3.6m/7.2m）與斜坡高度
         * 3. 依角色當前高度（safeQueryY）取可行走表面高度，避免樓板下方的單位被吸附至上層屋頂
         */
        _resolveWalkableGroundY(x, currentY, z) {
            const groundMod = TacticalWarfare.MapTerrainGround;
            const bldgMod = TacticalWarfare.MapBuildings;
            let terrainY = 0.0;
            let hasTerrainSample = false;

            if (groundMod) {
                if (typeof groundMod.getSurfaceHeightAt === 'function') {
                    const sH = groundMod.getSurfaceHeightAt(x, currentY, z);
                    if (typeof sH === 'number' && !Number.isNaN(sH)) {
                        terrainY = clamp(sH, 0.0, WORLD_MAX_Y);
                        hasTerrainSample = true;
                    }
                } else if (typeof groundMod.getHeightAt === 'function') {
                    const h = groundMod.getHeightAt(x, z);
                    if (typeof h === 'number' && !Number.isNaN(h)) {
                        terrainY = clamp(h, 0.0, WORLD_MAX_Y);
                        hasTerrainSample = true;
                    }
                }
            }

            const safeTerrainY = hasTerrainSample ? Math.max(0.0, terrainY) : 0.0;
            const safeQueryY = Math.max(0.0, typeof currentY === 'number' && !Number.isNaN(currentY) ? currentY : 0.0);

            if (bldgMod) {
                if (typeof bldgMod.getWalkableSurfaceHeightAt === 'function') {
                    const surfH = bldgMod.getWalkableSurfaceHeightAt(x, z, safeQueryY);
                    if (typeof surfH === 'number' && !Number.isNaN(surfH)) {
                        return clamp(Math.max(safeTerrainY, surfH, 0.0), 0.0, WORLD_MAX_Y);
                    }
                }

                let bH = null;
                if (typeof bldgMod.getWalkableHeightAt === 'function') {
                    bH = bldgMod.getWalkableHeightAt(x, safeQueryY, z);
                } else if (typeof bldgMod.getFloorHeightAt === 'function') {
                    bH = bldgMod.getFloorHeightAt(x, safeQueryY, z);
                } else if (typeof bldgMod.getHeightAt === 'function') {
                    bH = bldgMod.getHeightAt(x, z);
                }
                if (typeof bH === 'number' && !Number.isNaN(bH)) {
                    return clamp(Math.max(safeTerrainY, bH, 0.0), 0.0, WORLD_MAX_Y);
                }
            }

            return safeTerrainY;
        }

        /**
         * 純 JS 世界射線檢測（結合 PhysicsCollision 與 10_map_buildings.js 2D 空間雜湊網格射線檢測）
         */
        raycastWorld(origin, direction, maxDistance) {
            if (!origin || !direction) return null;
            const phys = TacticalWarfare.PhysicsCollision;
            const defaultMaxDist = (phys && phys.PHYSICS_CONFIG && typeof phys.PHYSICS_CONFIG.maxRayDistance === 'number')
                ? phys.PHYSICS_CONFIG.maxRayDistance
                : 300;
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

            const propsMod = TacticalWarfare.MapPropsCovers;
            if (propsMod && typeof propsMod.raycast === 'function') {
                const limitDist = bestHit ? bestHit.distance : maxDist;
                const prHit = propsMod.raycast(origin, direction, limitDist);
                if (prHit && prHit.hit && typeof prHit.distance === 'number' && (!bestHit || prHit.distance < bestHit.distance)) {
                    bestHit = prHit;
                }
            }

            return bestHit;
        }

        getDistrictAt(x, z) {
            const groundMod = TacticalWarfare.MapTerrainGround;
            if (groundMod && typeof groundMod.getDistrictAt === 'function') {
                return groundMod.getDistrictAt(x, z);
            }
            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod && typeof bldgMod.getDistrictAt === 'function') {
                return bldgMod.getDistrictAt(x, z);
            }
            const activeSpec = this._getActiveMapSpec(null);
            return activeSpec.defaultDistrict || 'range_shooting_gallery';
        }

        getBlockInfoAt(x, z) {
            const groundMod = TacticalWarfare.MapTerrainGround;
            if (groundMod && typeof groundMod.getBlockInfoAt === 'function') {
                return groundMod.getBlockInfoAt(x, z);
            }
            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod && typeof bldgMod.getBlockInfoAt === 'function') {
                return bldgMod.getBlockInfoAt(x, z);
            }
            return null;
        }

        _syncEnemyMeshPosition(soldier, pos) {
            if (!soldier || !pos) return;
            const nextX = pos.x;
            const nextY = typeof pos.y === 'number' && !Number.isNaN(pos.y)
                ? clamp(pos.y, WORLD_MIN_Y, WORLD_MAX_Y)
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
                if (typeof soldier.rootGroup.updateMatrixWorld === 'function') {
                    soldier.rootGroup.updateMatrixWorld(true);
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
                            targetPos.y = clamp(pos.y, WORLD_MIN_Y, WORLD_MAX_Y);
                        }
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
                if (item.ramp || item.isRamp || item.walkableRamp) {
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
            if (terrainMod) {
                if (spatialFilter && typeof terrainMod.queryCollidersNear === 'function') {
                    addCollection(terrainMod.queryCollidersNear(spatialFilter.x, spatialFilter.z, spatialFilter.radius || 14));
                } else {
                    if (typeof terrainMod.getColliders === 'function') addCollection(terrainMod.getColliders());
                    addCollection(terrainMod.colliders);
                }
            }

            const bldgMod = TacticalWarfare.MapBuildings;
            if (bldgMod) {
                // 若提供區域查詢座標，優先透過 10_map_buildings.js 2D 空間雜湊網格做 O(1) 局部檢索
                if (spatialFilter && typeof bldgMod.queryCollidersNear === 'function') {
                    addCollection(bldgMod.queryCollidersNear(spatialFilter.x, spatialFilter.z, spatialFilter.radius || 14));
                } else {
                    if (typeof bldgMod.getColliders === 'function') addCollection(bldgMod.getColliders());
                    if (typeof bldgMod.getBuildingColliders === 'function') addCollection(bldgMod.getBuildingColliders());
                    if (typeof bldgMod.getObstacles === 'function') addCollection(bldgMod.getObstacles());
                    if (typeof bldgMod.getBuildings === 'function') addCollection(bldgMod.getBuildings());
                    addCollection(bldgMod.colliders);
                    addCollection(bldgMod.obstacles);
                    addCollection(bldgMod.buildings);
                }
            }

            const propsMod = TacticalWarfare.MapPropsCovers;
            if (propsMod) {
                if (spatialFilter && typeof propsMod.queryCollidersNear === 'function') {
                    addCollection(propsMod.queryCollidersNear(spatialFilter.x, spatialFilter.z, spatialFilter.radius || 14));
                } else {
                    if (typeof propsMod.getColliders === 'function') addCollection(propsMod.getColliders());
                    if (typeof propsMod.getObstacles === 'function') addCollection(propsMod.getObstacles());
                    if (typeof propsMod.getCovers === 'function') addCollection(propsMod.getCovers());
                    addCollection(propsMod.colliders);
                    addCollection(propsMod.obstacles);
                    addCollection(propsMod.covers);
                }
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

            // 限制在當前地圖 09_map_terrain_ground.js 定義的安全邊界內（0.4 ~ width-0.4, 0.4 ~ depth-0.4）
            const groundMod = TacticalWarfare.MapTerrainGround;
            const activeSpec = this._getActiveMapSpec(null);
            const bounds = (groundMod && typeof groundMod.getPlayBounds === 'function')
                ? groundMod.getPlayBounds()
                : {
                    minX: 0.4,
                    maxX: activeSpec.width - 0.4,
                    minZ: 0.4,
                    maxZ: activeSpec.depth - 0.4
                };
            const clampedX = clamp(pos.x, bounds.minX, bounds.maxX);
            const clampedZ = clamp(pos.z, bounds.minZ, bounds.maxZ);
            if (clampedX !== pos.x || clampedZ !== pos.z) {
                pos.x = clampedX;
                pos.z = clampedZ;
                adjusted = true;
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
         * 五張緊湊戰術地圖敵軍出生點採樣器（對齊最新 09_map_terrain_ground.js 與 10_map_buildings.js）：
         * 1. 優先讀取 09 / 10 / 11 註冊的戰術建築分區出生點（機房冷通道、懸空天橋、貨櫃堆場、導播室、雷達塔與地堡）
         * 2. 不足時在當前地圖 getPlayBounds() 範圍內進行空間拒絕採樣並驗證 AABB 淨空
         */
        _sampleTacticalMapSpawns(count, playerPos) {
            const targetCount = Math.max(1, Math.floor(count || 12));
            const out = [];
            const phys = TacticalWarfare.PhysicsCollision;
            const groundMod = TacticalWarfare.MapTerrainGround;
            const bldgMod = TacticalWarfare.MapBuildings;
            const activeSpec = this._getActiveMapSpec(null);
            const bounds = (groundMod && typeof groundMod.getPlayBounds === 'function')
                ? groundMod.getPlayBounds()
                : { minX: 0.4, maxX: activeSpec.width - 0.4, minZ: 0.4, maxZ: activeSpec.depth - 0.4 };

            const defaultSpawn = (groundMod && typeof groundMod.getPlayerSpawnPoint === 'function')
                ? groundMod.getPlayerSpawnPoint()
                : ((bldgMod && typeof bldgMod.getPlayerSpawnPoint === 'function')
                    ? bldgMod.getPlayerSpawnPoint()
                    : activeSpec.playerSpawn);
            const pX = playerPos && typeof playerPos.x === 'number' ? playerPos.x : defaultSpawn.x;
            const pZ = playerPos && typeof playerPos.z === 'number' ? playerPos.z : defaultSpawn.z;
            const minPlayerClearDist = Math.min(activeSpec.width, activeSpec.depth) <= 80.0 ? 12.0 : 16.0;

            const isPointClear = (x, y, z) => {
                if (y < -0.1) return false;
                if (x < bounds.minX + 1.0 || x > bounds.maxX - 1.0 || z < bounds.minZ + 1.0 || z > bounds.maxZ - 1.0) {
                    return false;
                }
                if (Math.hypot(x - pX, z - pZ) < minPlayerClearDist) return false;
                for (let k = 0; k < out.length; k = k + 1) {
                    if (Math.hypot(x - out[k].x, z - out[k].z) < 4.5) return false;
                }
                const nearbyBoxes = this._collectCollisionBoxes(phys, { x: x, z: z, radius: 5.0 });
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

            // 1. 收集 09 / 10 / 11 註冊的出生點候選清單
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
                } else if (typeof mod.getSpawnPoints === 'function') {
                    pts = mod.getSpawnPoints();
                } else if (typeof mod.getRandomSpawnPoints === 'function') {
                    pts = mod.getRandomSpawnPoints(targetCount * 2, playerPos);
                } else if (Array.isArray(mod.spawnPoints)) {
                    pts = mod.spawnPoints;
                }
                if (Array.isArray(pts)) {
                    for (let p = 0; p < pts.length; p = p + 1) {
                        const rawPt = pts[p];
                        if (rawPt && typeof rawPt.x === 'number' && typeof rawPt.z === 'number') {
                            const hasExplicitY = typeof rawPt.y === 'number' && !Number.isNaN(rawPt.y);
                            const hintY = hasExplicitY ? rawPt.y : 0.0;
                            const resolvedY = (hasExplicitY && rawPt.y > 0.5)
                                ? rawPt.y
                                : this._resolveWalkableGroundY(rawPt.x, hintY, rawPt.z);
                            const districtTag = rawPt.district || rawPt.sector || this.getDistrictAt(rawPt.x, rawPt.z);
                            candidatePool.push({
                                x: rawPt.x,
                                y: resolvedY,
                                z: rawPt.z,
                                sector: districtTag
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
                if (isPointClear(pt.x, pt.y, pt.z)) {
                    out.push({ x: pt.x, y: pt.y, z: pt.z, sector: pt.sector });
                }
            }

            // 2. 不足數量時，於當前地圖 PlayBounds 內進行空間拒絕採樣
            const minSampleX = bounds.minX + 3.0;
            const maxSampleX = Math.max(minSampleX + 1.0, bounds.maxX - 3.0);
            const minSampleZ = bounds.minZ + 3.0;
            const maxSampleZ = Math.max(minSampleZ + 1.0, bounds.maxZ - 3.0);
            const maxRadius = Math.max(activeSpec.width, activeSpec.depth) * 0.65;

            let attempts = 0;
            const maxAttempts = targetCount * 40;
            while (out.length < targetCount && attempts < maxAttempts) {
                attempts = attempts + 1;
                let rx;
                let rz;
                if (Math.random() < 0.65) {
                    const ang = Math.random() * Math.PI * 2;
                    const dist = minPlayerClearDist + 2.0 + Math.random() * Math.max(12.0, maxRadius - minPlayerClearDist);
                    rx = clamp(pX + Math.cos(ang) * dist, minSampleX, maxSampleX);
                    rz = clamp(pZ + Math.sin(ang) * dist, minSampleZ, maxSampleZ);
                } else {
                    rx = minSampleX + Math.random() * (maxSampleX - minSampleX);
                    rz = minSampleZ + Math.random() * (maxSampleZ - minSampleZ);
                }

                const ry = this._resolveWalkableGroundY(rx, 0.0, rz);
                if (isPointClear(rx, ry, rz)) {
                    out.push({
                        x: rx,
                        y: ry,
                        z: rz,
                        sector: this.getDistrictAt(rx, rz)
                    });
                }
            }

            return out;
        }

        _sampleRandomWarzoneSpawns(count, playerPos) {
            return this._sampleTacticalMapSpawns(count, playerPos);
        }

        _resolveCharacterEntityCollisions(moveRes) {
            const phys = TacticalWarfare.PhysicsCollision;
            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (!meshMgr || typeof meshMgr.getAllSoldiers !== 'function') return false;

            const allSoldiers = meshMgr.getAllSoldiers();
            if (!Array.isArray(allSoldiers) || allSoldiers.length === 0) return false;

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

                    const obsB = this._resolveObstacleCollisionForPos(phys, posB, velB, rB, 1.72, null);
                    const curBY = typeof posB.y === 'number' ? posB.y : 0;
                    if (obsB || posB.x !== prevBX || posB.z !== prevBZ || curBY !== prevBY) {
                        anyEnemyMoved = true;
                        this._syncEnemyMeshPosition(sB, posB);
                        this._writeBackEnemyPositionToSources(sB.id, posB);
                    }
                }

                const obsA = this._resolveObstacleCollisionForPos(phys, posA, velA, rA, 1.72, null);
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

            // 1. 先讓戰術 AI 依多層級視野/聲學感知更新小隊分工、掩體探頭/盲射、投擲物與位移
            if (aiMod && typeof aiMod.update === 'function') {
                aiMod.update(dt, playerCtx);
            }

            // 2. 若敵軍正在執行 AI 戰術移動、掩體探頭、翻滾閃避或已鎖定目標，完整保留 AI 的位移、步態旗標與朝向
            if (locoMod && typeof locoMod.update === 'function') {
                const snapList = (meshMgr && typeof meshMgr.getAllSoldiers === 'function')
                    ? meshMgr.getAllSoldiers().map((s) => {
                        const ag = aiMod && typeof aiMod.getAgent === 'function' ? aiMod.getAgent(s.id) : null;
                        const aiSt = aiMod && typeof aiMod.getEnemyState === 'function' ? aiMod.getEnemyState(s.id) : null;
                        const activeAiState = (ag && ag.state) || (aiSt && aiSt.state) || 'patrol';
                        const isTacticalState = activeAiState !== 'patrol';
                        const keepAiControl = Boolean(
                            isTacticalState ||
                            (ag && (
                                ag.isStrafing ||
                                ag.isPeeking ||
                                ag.isSliding ||
                                ag.isEvading ||
                                ag.isBlindFiring ||
                                ag.isReloading ||
                                ag.hasLineOfSight ||
                                (ag.lastKnownPlayerPos && ag.memoryTimer > 0)
                            )) ||
                            (aiSt && (
                                aiSt.isStrafing ||
                                aiSt.isPeeking ||
                                aiSt.isSliding ||
                                aiSt.isBlindFiring ||
                                aiSt.isReloading ||
                                aiSt.hasLineOfSight ||
                                aiSt.hasTarget
                            ))
                        );
                        return {
                            soldier: s,
                            keepAiControl: keepAiControl,
                            pos: s && s.position ? { x: s.position.x, y: s.position.y, z: s.position.z } : null,
                            vel: s && s.velocity ? { x: s.velocity.x || 0, y: s.velocity.y || 0, z: s.velocity.z || 0 } : { x: 0, y: 0, z: 0 },
                            speed: typeof s.moveSpeed === 'number' ? s.moveSpeed : 0,
                            forwardSpeed: typeof s.forwardSpeed === 'number' ? s.forwardSpeed : undefined,
                            rightSpeed: typeof s.rightSpeed === 'number' ? s.rightSpeed : 0,
                            isMoving: typeof s.isMoving === 'boolean' ? s.isMoving : undefined,
                            isStrafing: Boolean(s.isStrafing),
                            isSprinting: typeof s.isSprinting === 'boolean' ? s.isSprinting : undefined,
                            isRunning: typeof s.isRunning === 'boolean' ? s.isRunning : undefined,
                            isWalking: typeof s.isWalking === 'boolean' ? s.isWalking : undefined,
                            isCrouching: typeof s.isCrouching === 'boolean' ? s.isCrouching : undefined,
                            isSliding: typeof s.isSliding === 'boolean' ? s.isSliding : undefined,
                            isPeeking: typeof s.isPeeking === 'boolean' ? s.isPeeking : undefined,
                            peekSide: typeof s.peekSide === 'number' ? s.peekSide : undefined,
                            isReloading: typeof s.isReloading === 'boolean' ? s.isReloading : undefined,
                            handSignal: s.handSignal || null,
                            yaw: s && typeof s.yaw === 'number' ? s.yaw : 0
                        };
                    })
                    : [];

                locoMod.update(dt, playerCtx);

                for (let i = 0; i < snapList.length; i = i + 1) {
                    const item = snapList[i];
                    const s = item.soldier;
                    if (!s || s.alive === false) continue;

                    if (item.keepAiControl && item.pos) {
                        s.position.x = item.pos.x;
                        s.position.y = item.pos.y;
                        s.position.z = item.pos.z;
                        s.velocity = item.vel;
                        s.moveSpeed = item.speed;
                        if (typeof item.forwardSpeed === 'number') {
                            s.forwardSpeed = item.forwardSpeed;
                        }
                        s.rightSpeed = item.rightSpeed;
                        if (typeof item.isMoving === 'boolean') {
                            s.isMoving = item.isMoving;
                        }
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
                        if (typeof item.isSliding === 'boolean') {
                            s.isSliding = item.isSliding;
                        }
                        if (typeof item.isPeeking === 'boolean') {
                            s.isPeeking = item.isPeeking;
                        }
                        if (typeof item.peekSide === 'number') {
                            s.peekSide = item.peekSide;
                        }
                        if (typeof item.isReloading === 'boolean') {
                            s.isReloading = item.isReloading;
                        }
                        s.handSignal = item.handSignal;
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

            // 3. 同步士兵實體外觀與狀態
            if (meshMgr && typeof meshMgr.update === 'function') {
                meshMgr.update(dt);
            }

            // 4. 更新上下半身 IK 瞄準、重心轉移與鎖地式戰術橫移步態
            this._updateEnemyUpperLowerIK(dt, playerCtx);

            // 5. 解析角色與環境/彼此碰撞並回寫矩陣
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

            const fallbackPlayerAim = (playerCtx && (playerCtx.eyePosition || playerCtx.position)) || null;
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
                    } else if (!aiState) {
                        if (aiMod.states && typeof aiMod.states.get === 'function') {
                            aiState = aiMod.states.get(s.id);
                        } else if (aiMod.enemies && typeof aiMod.enemies.get === 'function') {
                            aiState = aiMod.enemies.get(s.id);
                        }
                    }
                }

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
                    || (aiState && (aiState.velocity || aiState.vel))
                    || (aiAgent && aiAgent.velocity)
                    || (locoState && (locoState.velocity || locoState.vel))
                    || null;

                let moveSpeed = typeof s.moveSpeed === 'number' && !Number.isNaN(s.moveSpeed) ? s.moveSpeed : 0;
                if (aiState && typeof aiState.speed === 'number' && !Number.isNaN(aiState.speed) && aiState.speed > moveSpeed) {
                    moveSpeed = aiState.speed;
                }
                if (aiAgent && typeof aiAgent.speed === 'number' && !Number.isNaN(aiAgent.speed) && aiAgent.speed > moveSpeed) {
                    moveSpeed = aiAgent.speed;
                }
                if (locoState && typeof locoState.speed === 'number' && !Number.isNaN(locoState.speed) && locoState.speed > moveSpeed) {
                    moveSpeed = locoState.speed;
                }
                if (rawVel && typeof rawVel.x === 'number' && typeof rawVel.z === 'number') {
                    const horiz = Math.hypot(rawVel.x, rawVel.z);
                    if (horiz > moveSpeed) moveSpeed = horiz;
                }

                const isCrouching = Boolean(
                    s.isCrouching ||
                    (aiState && aiState.isCrouching) ||
                    (aiAgent && aiAgent.isCrouching) ||
                    (locoState && locoState.isCrouching)
                );
                const isSliding = Boolean(
                    s.isSliding ||
                    (aiState && aiState.isSliding) ||
                    (aiAgent && (aiAgent.isSliding || aiAgent.isEvading)) ||
                    (locoState && locoState.isSliding)
                );

                const forcedStrafing = Boolean(
                    s.isStrafing ||
                    (aiState && aiState.isStrafing) ||
                    (aiAgent && aiAgent.isStrafing)
                );
                const explicitSprinting = Boolean(
                    s.isSprinting ||
                    (aiState && (aiState.isSprinting || aiState.sprinting)) ||
                    (aiAgent && aiAgent.isSprinting) ||
                    (locoState && (locoState.isSprinting || locoState.sprinting))
                );
                const explicitRunning = Boolean(
                    s.isRunning ||
                    (aiState && (aiState.isRunning || aiState.running)) ||
                    (aiAgent && aiAgent.isRunning) ||
                    (locoState && (locoState.isRunning || locoState.running))
                );
                const explicitRun = explicitSprinting || explicitRunning;
                const explicitWalk = Boolean(
                    s.isWalking ||
                    (aiState && (aiState.isWalking || aiState.walking)) ||
                    (aiAgent && aiAgent.isWalking) ||
                    (locoState && (locoState.isWalking || locoState.walking))
                );
                const movingFlag = Boolean(
                    s.isMoving ||
                    forcedStrafing ||
                    explicitRun ||
                    explicitWalk ||
                    (aiState && (aiState.isMoving || aiState.moving)) ||
                    (aiAgent && aiAgent.isMoving) ||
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
                const strafeDirSign = (aiState && typeof aiState.strafeDir === 'number' && aiState.strafeDir !== 0)
                    ? (aiState.strafeDir >= 0 ? 1 : -1)
                    : (typeof s.rightSpeed === 'number' && Math.abs(s.rightSpeed) > 0.05
                        ? (s.rightSpeed >= 0 ? 1 : -1)
                        : (aiState && typeof aiState.rightSpeed === 'number' && Math.abs(aiState.rightSpeed) > 0.05
                            ? (aiState.rightSpeed >= 0 ? 1 : -1)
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

                const aiAware = aiState
                    ? Boolean(
                        aiState.hasTarget === true ||
                        aiState.hasLineOfSight === true ||
                        (aiAgent && aiAgent.lastKnownPlayerPos && aiAgent.memoryTimer > 0) ||
                        (aiState.hasTarget !== false && aiState.alerted !== false)
                    )
                    : true;

                const resolvedAimTarget = (aiState && aiState.aimTarget)
                    || (aiAgent && aiAgent.aimTarget)
                    || fallbackPlayerAim;
                const hasTarget = Boolean(resolvedAimTarget && playerAlive && aiAware);

                const sPos = this._resolveEntityPos(s);
                const enemyInIndoors = sPos ? this._isEntityInIndoorZone(sPos.x, sPos.y, sPos.z) : false;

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
                    inTunnel: enemyInIndoors,
                    inIndoors: enemyInIndoors,
                    isSprinting: Boolean(isForward && !isCrouching && !isSliding && explicitSprinting && !explicitWalk),
                    isRunning: Boolean(isForward && !isCrouching && !isSliding && explicitRun && !explicitWalk),
                    isWalking: Boolean(isForward && !isCrouching && !isSliding && explicitWalk && !explicitRun),
                    isPeeking: Boolean(
                        s.isPeeking ||
                        (aiState && (aiState.isPeeking || aiState.peek)) ||
                        (aiAgent && aiAgent.isPeeking) ||
                        (locoState && (locoState.isPeeking || locoState.peek))
                    ),
                    peekSide: typeof s.peekSide === 'number'
                        ? s.peekSide
                        : ((aiState && typeof aiState.peekSide === 'number') ? aiState.peekSide : 1),
                    isBlindFiring: Boolean(
                        (aiState && aiState.isBlindFiring) ||
                        (aiAgent && aiAgent.isBlindFiring)
                    ),
                    isReloading: Boolean(
                        s.isReloading ||
                        (aiState && aiState.isReloading) ||
                        (aiAgent && aiAgent.isReloading)
                    ),
                    handSignal: s.handSignal || (aiState && aiState.handSignal) || (aiAgent && aiAgent.handSignal) || null,
                    suppressionLevel: (aiState && typeof aiState.suppressionLevel === 'number')
                        ? aiState.suppressionLevel
                        : ((aiAgent && typeof aiAgent.suppressionLevel === 'number') ? aiAgent.suppressionLevel : 0),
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

            const pbrCtx = this._getPbrContextPayload();
            const rawMapId = GameState && typeof GameState.get === 'function'
                ? GameState.get('world.mapId', DEFAULT_TACTICAL_MAP_ID)
                : DEFAULT_TACTICAL_MAP_ID;
            const targetMapId = this._normalizeMapId(rawMapId);
            const spec = this._getActiveMapSpec(targetMapId);
            const mapSpan = Math.max(spec.width, spec.depth);

            const bldgMismatch = Boolean(bldgMod && bldgMod.initialized && !this._isSameMapGroup(bldgMod.currentMapId, targetMapId));
            const terrainMismatch = Boolean(terrainMod && terrainMod.initialized && !this._isSameMapGroup(terrainMod.currentMapId, targetMapId));
            const propsMismatch = Boolean(propsMod && propsMod.initialized && !this._isSameMapGroup(propsMod.currentMapId, targetMapId));

            if (force || bldgMismatch || terrainMismatch || propsMismatch) {
                const archConstraints = this._resolveArchitectConstraints(pbrCtx);
                const buildingBlueprints = this._resolveBuildingBlueprints();
                const mapMeta = {
                    mapId: targetMapId,
                    mapSpec: spec,
                    mapWidth: spec.width,
                    mapDepth: spec.depth,
                    mapSize: mapSpan,
                    architectConstraints: archConstraints,
                    buildingBlueprints: buildingBlueprints
                };
                if (terrainMod && terrainMod.initialized && typeof terrainMod.setMap === 'function') {
                    terrainMod.setMap(targetMapId, Object.assign({ buildings: bldgMod }, pbrCtx, mapMeta));
                }
                if (bldgMod && bldgMod.initialized && typeof bldgMod.setMap === 'function') {
                    bldgMod.setMap(targetMapId, Object.assign({ terrain: terrainMod }, pbrCtx, mapMeta));
                }
                if (propsMod && propsMod.initialized && typeof propsMod.setMap === 'function') {
                    propsMod.setMap(targetMapId, Object.assign({ terrain: terrainMod, buildings: bldgMod }, pbrCtx, mapMeta));
                }
                const atmosMod = TacticalWarfare.AtmosphereLighting || TacticalWarfare.LightingAtmosphere || null;
                if (atmosMod && typeof atmosMod.setMap === 'function') {
                    atmosMod.setMap(targetMapId, mapMeta);
                }
                if (TacticalWarfare.PhysicsCollision && typeof TacticalWarfare.PhysicsCollision.setMapBounds === 'function') {
                    TacticalWarfare.PhysicsCollision.setMapBounds({
                        minX: 0.4,
                        maxX: spec.width - 0.4,
                        minZ: 0.4,
                        maxZ: spec.depth - 0.4,
                        mapId: targetMapId
                    });
                }
            }
        }

        switchMap(mapId, options) {
            const opts = options || {};
            const targetMapId = this._normalizeMapId(mapId);
            const isFiringRange = targetMapId === DEFAULT_FIRING_RANGE_MAP_ID;

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('world', { mapId: targetMapId }, true);
                GameState.patch('match', { isFiringRange: isFiringRange }, true);
            }

            this._syncMapForCurrentState(true);

            if (opts.respawnEntities !== false && this._getCurrentPhase() === 'combat') {
                this.startCombat(opts.waveNumber || 1, {
                    mapId: targetMapId,
                    isFiringRange: isFiringRange
                });
            }

            return this._getActiveMapSpec(targetMapId);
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

            if (scene) {
                this.scene = scene;
            }

            return {
                scene: scene,
                camera: camera,
                weaponCamera: weaponCamera
            };
        }

        _ensureHandsController(scene, camera, weaponCamera) {
            const fallbackView = this._resolveSceneAndCamera();
            const resolved = {
                scene: scene || fallbackView.scene,
                camera: camera || fallbackView.camera,
                weaponCamera: weaponCamera || fallbackView.weaponCamera
            };

            const viewParent = resolved.weaponCamera || resolved.camera || resolved.scene || null;
            let handsCtrl = TacticalWarfare.FpHandsAnatomy || TacticalWarfare.fpHandsAnatomy || null;

            if (!handsCtrl && typeof TacticalWarfare.createTacticalHandsController === 'function') {
                handsCtrl = TacticalWarfare.createTacticalHandsController(viewParent, resolved.camera);
            }

            if (handsCtrl && typeof handsCtrl.init === 'function') {
                handsCtrl.init({
                    parentGroup: viewParent,
                    weaponCamera: resolved.weaponCamera,
                    camera: resolved.camera,
                    scene: resolved.scene
                });
            }

            return handsCtrl;
        }

        _setHandsVisible(visible) {
            const isVisible = Boolean(visible);
            const handsCtrl = TacticalWarfare.FpHandsAnatomy || TacticalWarfare.fpHandsAnatomy || null;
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

            const handsCtrl = TacticalWarfare.FpHandsAnatomy || TacticalWarfare.fpHandsAnatomy || null;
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
            this.scene = scene;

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

            // 1. 初始化 07 程序化 PBR 材質工廠（含四大工程建築約束與五張原創戰術地圖 PBR 材質調色盤）
            const pbrFactory = this._getPbrTextureFactory();
            if (pbrFactory && typeof pbrFactory.init === 'function' && !pbrFactory.initialized) {
                const quality = (GameState && typeof GameState.get === 'function')
                    ? GameState.get('settings.graphicsQuality', 'high')
                    : 'high';
                pbrFactory.init({ scene: scene, quality: quality });
            }
            const pbrCtx = this._getPbrContextPayload(pbrFactory);

            const initialMapId = this._normalizeMapId(
                opts.mapId || (GameState && typeof GameState.get === 'function' ? GameState.get('world.mapId', DEFAULT_TACTICAL_MAP_ID) : DEFAULT_TACTICAL_MAP_ID)
            );
            const initialSpec = this._getActiveMapSpec(initialMapId);
            const initialMapSpan = Math.max(initialSpec.width, initialSpec.depth);

            // 2. 初始化大氣光影與距離霧效（Fog）
            const atmosMod = TacticalWarfare.AtmosphereLighting || TacticalWarfare.LightingAtmosphere || null;
            if (atmosMod && typeof atmosMod.init === 'function' && !atmosMod.initialized) {
                atmosMod.init({
                    scene: scene,
                    mapId: initialMapId,
                    mapSpec: initialSpec,
                    mapSize: initialMapSpan,
                    mapWidth: initialSpec.width,
                    mapDepth: initialSpec.depth
                });
            }
            if (initialMapId === 'warzone_urban_ruins' && scene && global.THREE) {
                scene.background = new global.THREE.Color(0x6e6a63);
                scene.fog = new global.THREE.FogExp2(0x6e6a63, 0.0085);
            }

            // 3. 初始化物理碰撞與射線檢測系統（同步對接 09 與 10 五張原創緊湊戰術地圖常數）
            const terrainMod = TacticalWarfare.MapTerrainGround || null;
            const terrainRegMod = this._getTerrainModuleExport();
            const terrainConfig = (terrainRegMod && terrainRegMod.TERRAIN_CONFIG) || (terrainMod && terrainMod.TERRAIN_CONFIG) || null;
            const architectConstraints = this._resolveArchitectConstraints(pbrCtx);
            const buildingBlueprints = this._resolveBuildingBlueprints();

            if (TacticalWarfare.PhysicsCollision && typeof TacticalWarfare.PhysicsCollision.init === 'function' && !TacticalWarfare.PhysicsCollision.initialized) {
                TacticalWarfare.PhysicsCollision.init({
                    scene: scene,
                    mapId: initialMapId,
                    mapSpec: initialSpec,
                    mapSize: initialMapSpan,
                    mapWidth: initialSpec.width,
                    mapDepth: initialSpec.depth,
                    terrainConfig: terrainConfig,
                    architectConstraints: architectConstraints,
                    buildingBlueprints: buildingBlueprints,
                    getGroundHeight: (x, z, currentY) => this._resolveWalkableGroundY(x, currentY, z)
                });
            }

            // 4. 初始化 09 五張原創緊湊戰術地圖（網格座標系、多層樓板地坪、地面標線與出生點系統）
            if (terrainMod && typeof terrainMod.init === 'function' && !terrainMod.initialized) {
                terrainMod.init(Object.assign({
                    scene: scene,
                    physics: TacticalWarfare.PhysicsCollision,
                    buildings: TacticalWarfare.MapBuildings || null,
                    mapId: initialMapId,
                    mapSpec: initialSpec,
                    mapSize: initialMapSpan,
                    mapWidth: initialSpec.width,
                    mapDepth: initialSpec.depth
                }, pbrCtx, {
                    architectConstraints: architectConstraints
                }));
            }

            // 5. 初始化 10 五張戰術地圖建築與立體結構系統（殺戮屋、零度伺服器機房、24號高架月台倉儲、午夜演播廳、孤狼雷達哨站）
            if (TacticalWarfare.MapBuildings && typeof TacticalWarfare.MapBuildings.init === 'function' && !TacticalWarfare.MapBuildings.initialized) {
                TacticalWarfare.MapBuildings.init(Object.assign({
                    scene: scene,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: terrainMod,
                    mapId: initialMapId,
                    mapSpec: initialSpec,
                    mapSize: initialMapSpan,
                    mapWidth: initialSpec.width,
                    mapDepth: initialSpec.depth,
                    buildingBlueprints: buildingBlueprints
                }, pbrCtx, {
                    architectConstraints: architectConstraints
                }));
            }

            if (TacticalWarfare.MapPropsCovers && typeof TacticalWarfare.MapPropsCovers.init === 'function' && !TacticalWarfare.MapPropsCovers.initialized) {
                TacticalWarfare.MapPropsCovers.init(Object.assign({
                    scene: scene,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrain: terrainMod,
                    buildings: TacticalWarfare.MapBuildings,
                    mapId: initialMapId,
                    mapSpec: initialSpec,
                    mapSize: initialMapSpan,
                    mapWidth: initialSpec.width,
                    mapDepth: initialSpec.depth,
                    buildingBlueprints: buildingBlueprints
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
                    buildings: TacticalWarfare.MapBuildings,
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
                    buildings: TacticalWarfare.MapBuildings,
                    propsCovers: TacticalWarfare.MapPropsCovers,
                    inputSystem: inputCtrl,
                    camera: camera
                });
            }

            this._ensureHandsController(scene, camera, weaponCamera);

            if (TacticalWarfare.BallisticsRecoil && typeof TacticalWarfare.BallisticsRecoil.init === 'function' && !TacticalWarfare.BallisticsRecoil.initialized) {
                TacticalWarfare.BallisticsRecoil.init({
                    scene: scene,
                    camera: camera,
                    inputSystem: inputCtrl,
                    physics: TacticalWarfare.PhysicsCollision,
                    buildings: TacticalWarfare.MapBuildings,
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
                    terrain: terrainMod,
                    buildings: TacticalWarfare.MapBuildings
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
                    terrain: terrainMod,
                    buildings: TacticalWarfare.MapBuildings,
                    terrainConfig: terrainConfig,
                    mapId: initialMapId,
                    mapSpec: initialSpec,
                    architectConstraints: architectConstraints,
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
                    buildings: TacticalWarfare.MapBuildings,
                    propsCovers: TacticalWarfare.MapPropsCovers,
                    terrainConfig: terrainConfig,
                    mapId: initialMapId,
                    mapSpec: initialSpec,
                    architectConstraints: architectConstraints,
                    sampleSpawnPoints: (count, pPos) => this._sampleTacticalMapSpawns(count, pPos)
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
                    buildings: TacticalWarfare.MapBuildings,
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
                    buildings: TacticalWarfare.MapBuildings,
                    propsCovers: TacticalWarfare.MapPropsCovers,
                    physics: TacticalWarfare.PhysicsCollision,
                    terrainConfig: terrainConfig,
                    mapId: initialMapId,
                    mapSpec: initialSpec,
                    sampleSpawnPoints: (count, pPos) => this._sampleTacticalMapSpawns(count, pPos),
                    mode: opts.mode || 'wave_survival'
                });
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

            const fireEvents = [
                Events.WEAPON_FIRE,
                Events.WEAPON_SHOOT,
                Events.FIRE_WEAPON,
                Events.BALLISTICS_FIRE,
                Events.SHOT_FIRED,
                Events.ENEMY_FIRE,
                'weapon:fire',
                'weapon:shoot',
                'fire:weapon',
                'enemy:fire'
            ].filter(Boolean);

            for (let i = 0; i < fireEvents.length; i = i + 1) {
                this._unsubscribers.push(
                    EventBus.on(fireEvents[i], (payload) => {
                        const enemyId = payload && (payload.enemyId || payload.shooterId || (payload.enemy && payload.enemy.id));
                        if (enemyId && TacticalWarfare.EnemyUpperLowerIK && typeof TacticalWarfare.EnemyUpperLowerIK.triggerEnemyFireKick === 'function') {
                            const kickIntensity = payload && typeof payload.intensity === 'number'
                                ? payload.intensity
                                : (payload && payload.isBlindFire ? 1.25 : undefined);
                            TacticalWarfare.EnemyUpperLowerIK.triggerEnemyFireKick(enemyId, kickIntensity);
                        }
                        if (!enemyId) {
                            const optMod = TacticalWarfare.WeaponOpticsLaser;
                            if (optMod && typeof optMod._triggerFireRecoilPulse === 'function') {
                                const wId = (payload && (payload.weaponId || payload.id)) || this._activeWeaponId;
                                optMod._triggerFireRecoilPulse(wId === 'AX50' ? 1.35 : 0.75);
                            }

                            const aiMod = TacticalWarfare.EnemyTacticalAI;
                            if (aiMod && !this._isFiringRangeMode()) {
                                const resolvedView = this._resolveSceneAndCamera();
                                const cam = resolvedView.camera;
                                const playerMod = TacticalWarfare.PlayerMovement;
                                const origin = (payload && (payload.origin || payload.position))
                                    || (playerMod && (playerMod.eyePosition || playerMod.position))
                                    || (cam && cam.position ? { x: cam.position.x, y: cam.position.y, z: cam.position.z } : null);

                                let dir = payload && (payload.direction || payload.dir);
                                if (!dir && cam && typeof cam.getWorldDirection === 'function' && global.THREE) {
                                    const tmp = new global.THREE.Vector3();
                                    cam.getWorldDirection(tmp);
                                    dir = { x: tmp.x, y: tmp.y, z: tmp.z };
                                }

                                const hasExistingOrigin = Boolean(payload && (payload.origin || payload.position));
                                if (!hasExistingOrigin && origin && typeof aiMod._alertNearbyAgents === 'function') {
                                    const muzzleMod = GameState && typeof GameState.get === 'function' ? GameState.get('gunsmith.muzzle', '') : '';
                                    const isSuppressed = Boolean(
                                        (payload && (payload.suppressed || payload.isSuppressed)) ||
                                        String(muzzleMod).toLowerCase().indexOf('suppressor') !== -1 ||
                                        String(muzzleMod).toLowerCase().indexOf('silencer') !== -1
                                    );
                                    const aiCfg = aiMod.TACTICAL_AI_CONFIG || null;
                                    const supRange = (aiCfg && typeof aiCfg.suppressedAudioRange === 'number') ? aiCfg.suppressedAudioRange : 14.0;
                                    const loudRange = (aiCfg && typeof aiCfg.gunshotAudioRange === 'number') ? aiCfg.gunshotAudioRange : 38.0;
                                    aiMod._alertNearbyAgents(origin, isSuppressed ? supRange : loudRange, false, isSuppressed ? 1.8 : 0.9);
                                    if (dir && typeof aiMod._applyBulletSuppression === 'function') {
                                        aiMod._applyBulletSuppression(origin, dir);
                                    }
                                }
                            }
                        }
                    })
                );
            }

            const flashEvents = [
                Events.PLAYER_FLASHED,
                Events.FLASHBANG_DETONATED,
                'player:flashed'
            ].filter(Boolean);

            for (let i = 0; i < flashEvents.length; i = i + 1) {
                this._unsubscribers.push(
                    EventBus.on(flashEvents[i], (payload) => {
                        if (this._isFiringRangeMode()) return;
                        const intensity = payload && typeof payload.intensity === 'number' ? payload.intensity : 0.85;
                        const duration = payload && typeof payload.duration === 'number' ? payload.duration : 2.2;
                        this._triggerFlashbangBlindEffect(intensity, duration);
                    })
                );
            }

            const radioEvents = Array.from(new Set([
                Events.TACTICAL_RADIO_CALLOUT,
                Events.ENEMY_RADIO,
                'enemy:radio_callout',
                Events.AI_RADIO_CALLOUT,
                'ai:radio_callout'
            ].filter(Boolean)));

            for (let i = 0; i < radioEvents.length; i = i + 1) {
                this._unsubscribers.push(
                    EventBus.on(radioEvents[i], (payload) => {
                        if (!payload) return;
                        if (payload.enemyId && payload.gesture) {
                            const meshMgr = TacticalWarfare.EnemySoldierMesh;
                            const soldier = meshMgr && typeof meshMgr.getSoldier === 'function'
                                ? meshMgr.getSoldier(payload.enemyId)
                                : null;
                            if (soldier) {
                                soldier.handSignal = payload.gesture;
                                soldier.handSignalTimer = 1.35;
                            }
                        }
                        if (payload.text && TacticalWarfare.UiCombatHud && typeof TacticalWarfare.UiCombatHud.showRadioCallout === 'function') {
                            TacticalWarfare.UiCombatHud.showRadioCallout(payload);
                        }
                    })
                );
            }

            const handSignalEvents = Array.from(new Set([
                Events.TACTICAL_HAND_SIGNAL,
                'enemy:hand_signal'
            ].filter(Boolean)));

            for (let i = 0; i < handSignalEvents.length; i = i + 1) {
                this._unsubscribers.push(
                    EventBus.on(handSignalEvents[i], (payload) => {
                        if (!payload || !payload.enemyId || !payload.gesture) return;
                        const meshMgr = TacticalWarfare.EnemySoldierMesh;
                        const soldier = meshMgr && typeof meshMgr.getSoldier === 'function'
                            ? meshMgr.getSoldier(payload.enemyId)
                            : null;
                        if (soldier) {
                            soldier.handSignal = payload.gesture;
                            soldier.handSignalTimer = typeof payload.duration === 'number' ? payload.duration : 1.35;
                        }
                        const ikMod = TacticalWarfare.EnemyUpperLowerIK;
                        if (ikMod && typeof ikMod.triggerHandSignal === 'function') {
                            ikMod.triggerHandSignal(payload.enemyId, payload.gesture, payload.duration || 1.35);
                        }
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
                        } else if (payload.path === 'settings.graphicsQuality') {
                            const pbrFactory = this._getPbrTextureFactory();
                            if (pbrFactory && typeof pbrFactory.init === 'function' && typeof payload.value === 'string') {
                                pbrFactory.init({ quality: payload.value });
                            }
                        } else if (payload.path === 'phase') {
                            const nextPhase = typeof payload.value === 'string' ? payload.value.toLowerCase() : '';
                            if (nextPhase === 'combat') {
                                this._setLobby3dActive(false);
                            } else if (nextPhase === 'lobby') {
                                this._setLobby3dActive(true, this._getSelectedWeaponId('M4A1'));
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

            // 對接 11_map_props_covers.js：橋接手榴彈爆炸事件至 EXPLOSION_TRIGGERED，並處理補給拾取與油桶引爆回饋
            if (Events.EXPLOSION && Events.EXPLOSION_TRIGGERED) {
                this._unsubscribers.push(
                    EventBus.on(Events.EXPLOSION, (payload) => {
                        if (!payload || !payload.position) return;
                        EventBus.emit(Events.EXPLOSION_TRIGGERED, {
                            position: payload.position,
                            radius: payload.radius || 7.5,
                            maxDamage: payload.damage || 140,
                            source: payload.source || 'grenade'
                        });
                    })
                );
            }

            if (Events.BARREL_DETONATED) {
                this._unsubscribers.push(
                    EventBus.on(Events.BARREL_DETONATED, (payload) => {
                        if (!payload || !payload.position) return;
                        if (TacticalWarfare.VfxParticleEngine && typeof TacticalWarfare.VfxParticleEngine.spawnExplosion === 'function') {
                            TacticalWarfare.VfxParticleEngine.spawnExplosion(payload.position, payload.radius || 8.5);
                        }
                        if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.triggerActionShake === 'function') {
                            TacticalWarfare.CameraRigShake.triggerActionShake('explosion', 0.9);
                        }
                    })
                );
            }

            if (Events.PICKUP_COLLECTED) {
                this._unsubscribers.push(
                    EventBus.on(Events.PICKUP_COLLECTED, (payload) => {
                        if (!payload || !GameState) return;
                        const curHp = Number(GameState.get('player.hp', 100)) || 0;
                        const maxHp = Number(GameState.get('player.maxHp', 100)) || 100;
                        const curArmor = Number(GameState.get('player.armor', 0)) || 0;
                        const maxArmor = Number(GameState.get('player.maxArmor', 100)) || 100;

                        if (payload.type === 'medkit' || payload.type === 'supply') {
                            const nextHp = Math.min(maxHp, curHp + (payload.healAmount || 35));
                            if (typeof GameState.set === 'function') GameState.set('player.hp', nextHp);
                        }
                        if (payload.type === 'armor_plate' || payload.type === 'supply') {
                            const nextArmor = Math.min(maxArmor, curArmor + (payload.plates || 2) * 25);
                            if (typeof GameState.set === 'function') GameState.set('player.armor', nextArmor);
                        }
                        if (TacticalWarfare.WeaponController && typeof TacticalWarfare.WeaponController.refillAmmo === 'function') {
                            TacticalWarfare.WeaponController.refillAmmo(payload.ammoRatio || 0.5);
                        }
                    })
                );
            }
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

            this._grenadeCooldown = 1.2;
            const fuseTime = 1.8;
            this._activeGrenades.push({
                mesh: mesh,
                geo: geo,
                mat: mat,
                pos: spawnPos,
                vel: velocity,
                fuse: fuseTime
            });

            if (EventBus) {
                const estFlight = 1.05;
                const predX = spawnPos.x + velocity.x * estFlight;
                const predZ = spawnPos.z + velocity.z * estFlight;
                const predY = this._resolveWalkableGroundY(predX, spawnPos.y, predZ) + 0.1;
                const predictedLanding = {
                    x: predX,
                    y: predY,
                    z: predZ
                };
                const grenadeEvt = Events.GRENADE_THROWN || Events.EXPLOSION_WARNING || 'grenade:thrown';
                EventBus.emit(grenadeEvt, {
                    origin: { x: spawnPos.x, y: spawnPos.y, z: spawnPos.z },
                    position: predictedLanding,
                    targetPos: predictedLanding,
                    isEnemyThrowable: false
                });
            }
        }

        _updateGrenades(dt) {
            if (this._grenadeCooldown > 0) {
                this._grenadeCooldown = Math.max(0, this._grenadeCooldown - dt);
            }
            if (!this._activeGrenades.length) return;

            const remaining = [];

            for (let i = 0; i < this._activeGrenades.length; i = i + 1) {
                const g = this._activeGrenades[i];
                g.fuse -= dt;
                g.vel.y -= 18.5 * dt;
                g.pos.x += g.vel.x * dt;
                g.pos.y += g.vel.y * dt;
                g.pos.z += g.vel.z * dt;

                const groundY = this._resolveWalkableGroundY(g.pos.x, g.pos.y, g.pos.z);
                const floorY = groundY + 0.085;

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
                    this._detonateGrenade(g.pos);
                    if (this._grenadeGroup && g.mesh) {
                        this._grenadeGroup.remove(g.mesh);
                    }
                    if (g.geo && typeof g.geo.dispose === 'function') g.geo.dispose();
                    if (g.mat && typeof g.mat.dispose === 'function') g.mat.dispose();
                } else {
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
            }

            if (EventBus && Events.EXPLOSION) {
                EventBus.emit(Events.EXPLOSION, {
                    position: { x: pos.x, y: pos.y, z: pos.z },
                    radius: blastRadius,
                    damage: maxDamage,
                    isEnemyThrowable: false
                });
            }

            if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.triggerActionShake === 'function') {
                TacticalWarfare.CameraRigShake.triggerActionShake('explosion', 0.85);
            } else if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.addShake === 'function') {
                TacticalWarfare.CameraRigShake.addShake(0.45);
            }

            const isRange = this._isFiringRangeMode();
            if (!isRange) {
                const aiMod = TacticalWarfare.EnemyTacticalAI;
                if (!aiMod || !aiMod.initialized) {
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
                }
            }

            const expMod = TacticalWarfare.MapPropsCovers || TacticalWarfare.MapExplosivesPickups;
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
        }

        startCombat(waveNumber, opts) {
            const cfg = opts || {};
            const isFiringRange = Boolean(cfg.isFiringRange);
            const rawMapId = cfg.mapId
                || (isFiringRange
                    ? DEFAULT_FIRING_RANGE_MAP_ID
                    : (GameState && typeof GameState.get === 'function'
                        ? GameState.get('world.mapId', DEFAULT_TACTICAL_MAP_ID)
                        : DEFAULT_TACTICAL_MAP_ID));
            const mapId = isFiringRange ? DEFAULT_FIRING_RANGE_MAP_ID : this._normalizeMapId(rawMapId);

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

            const terrainMod = TacticalWarfare.MapTerrainGround;
            const bldgMod = TacticalWarfare.MapBuildings;
            const activeSpec = this._getActiveMapSpec(mapId);
            const preferredSpawn = (terrainMod && typeof terrainMod.getPlayerSpawnPoint === 'function')
                ? terrainMod.getPlayerSpawnPoint()
                : ((bldgMod && typeof bldgMod.getPlayerSpawnPoint === 'function')
                    ? bldgMod.getPlayerSpawnPoint()
                    : activeSpec.playerSpawn);

            if (TacticalWarfare.PlayerMovement) {
                const safeSpawn = preferredSpawn ? {
                    x: preferredSpawn.x,
                    y: this._resolveWalkableGroundY(preferredSpawn.x, preferredSpawn.y || 0, preferredSpawn.z),
                    z: preferredSpawn.z,
                    yaw: typeof preferredSpawn.yaw === 'number' ? preferredSpawn.yaw : 0
                } : null;
                if (typeof TacticalWarfare.PlayerMovement.resetToSpawn === 'function') {
                    TacticalWarfare.PlayerMovement.resetToSpawn(safeSpawn);
                } else if (safeSpawn && TacticalWarfare.PlayerMovement.position) {
                    TacticalWarfare.PlayerMovement.position.x = safeSpawn.x;
                    TacticalWarfare.PlayerMovement.position.y = safeSpawn.y;
                    TacticalWarfare.PlayerMovement.position.z = safeSpawn.z;
                }
                if (safeSpawn && typeof safeSpawn.yaw === 'number' && typeof TacticalWarfare.PlayerMovement.yaw === 'number') {
                    TacticalWarfare.PlayerMovement.yaw = safeSpawn.yaw;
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
                const playerPos = (TacticalWarfare.PlayerMovement && TacticalWarfare.PlayerMovement.position) || preferredSpawn || activeSpec.playerSpawn;
                const randomSpawns = this._sampleTacticalMapSpawns(24, playerPos);
                if (typeof TacticalWarfare.GameModeManager.setSpawnPoints === 'function') {
                    TacticalWarfare.GameModeManager.setSpawnPoints(randomSpawns);
                }
                TacticalWarfare.GameModeManager.startMatch(waveNumber || 1, {
                    spawnPoints: randomSpawns,
                    sampleSpawnPoints: (count, pPos) => this._sampleTacticalMapSpawns(count, pPos || playerPos)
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

            if (GameState && typeof GameState.patch === 'function') {
                GameState.patch('match', { isFiringRange: false }, true);
                GameState.patch('weapons', { isAiming: false, isReloading: false, reloadProgress: 0 }, true);
                GameState.patch('weapon', { isReloading: false, reloadProgress: 0 }, true);
            }
            this._isAiming = false;
            this._setGamePhase('lobby');
            this._clearGrenades();
            this._clearFlashbangBlindEffect();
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
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const phase = this._getCurrentPhase();
            const isFiringRange = this._isFiringRangeMode();

            this._updateFlashbangBlindEffect(dt);

            if (TacticalWarfare.UiHudCustomizer && typeof TacticalWarfare.UiHudCustomizer.applyElementLayouts === 'function') {
                TacticalWarfare.UiHudCustomizer.applyElementLayouts();
            }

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

                if (phase === 'combat' && TacticalWarfare.PlayerMovement && TacticalWarfare.PlayerMovement.position) {
                    const pPos = TacticalWarfare.PlayerMovement.position;
                    const floorY = this._resolveWalkableGroundY(pPos.x, pPos.y, pPos.z);
                    if (typeof floorY === 'number' && !Number.isNaN(floorY) && pPos.y < floorY - 0.25) {
                        const liftDelta = floorY - pPos.y;
                        pPos.y = floorY;
                        if (TacticalWarfare.PlayerMovement.velocity && TacticalWarfare.PlayerMovement.velocity.y < 0) {
                            TacticalWarfare.PlayerMovement.velocity.y = 0;
                        }
                        if (TacticalWarfare.PlayerMovement.eyePosition) {
                            TacticalWarfare.PlayerMovement.eyePosition.y += liftDelta;
                        }
                        const viewCam = this._resolveSceneAndCamera().camera;
                        if (viewCam && viewCam.position) {
                            viewCam.position.y += liftDelta;
                        }
                        if (moveRes) {
                            moveRes.isGrounded = true;
                            moveRes.isFalling = false;
                        }
                    }
                }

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

                const handsCtrl = this._ensureHandsController(resolvedView.scene, camera, resolvedView.weaponCamera);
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

                const playerAlive = GameState && typeof GameState.get === 'function'
                    ? !Boolean(GameState.get('player.isDead', false)) && Boolean(GameState.get('player.alive', true))
                    : true;

                const fallbackSpawn = this._getActiveMapSpec(null).playerSpawn;
                const pPos = moveRes ? moveRes.position : { x: fallbackSpawn.x, y: fallbackSpawn.y, z: fallbackSpawn.z };
                const playerInIndoors = !isFiringRange && pPos
                    ? this._isEntityInIndoorZone(pPos.x, pPos.y, pPos.z)
                    : false;

                if (GameState && typeof GameState.patch === 'function') {
                    GameState.patch('player', {
                        inTunnel: playerInIndoors,
                        inIndoors: playerInIndoors
                    }, true);
                }

                const atmosMod = TacticalWarfare.AtmosphereLighting || TacticalWarfare.LightingAtmosphere;
                const isLowLightEnv = Boolean(
                    playerInIndoors ||
                    (GameState && typeof GameState.get === 'function' && (GameState.get('player.inShadow', false) || GameState.get('world.isNight', false))) ||
                    (atmosMod && (atmosMod.isNight || atmosMod.mode === 'night' || atmosMod.preset === 'night'))
                );

                const playerCtx = {
                    position: pPos,
                    eyePosition: moveRes ? moveRes.eyePosition : { x: fallbackSpawn.x, y: fallbackSpawn.y + 1.68, z: fallbackSpawn.z },
                    velocity: moveRes && moveRes.velocity ? moveRes.velocity : null,
                    isMoving: syncedMove.isMoving,
                    isSprinting: syncedMove.isSprinting,
                    isCrouching: syncedMove.isCrouching || syncedMove.isProne,
                    isProne: syncedMove.isProne,
                    isSliding: syncedMove.isSliding,
                    isDiving: syncedMove.isDiving,
                    isAiming: isAiming,
                    isAds: isAiming,
                    isFlashed: this._flashbangTimer > 0,
                    inTunnel: playerInIndoors,
                    inIndoors: playerInIndoors,
                    inShadow: isLowLightEnv,
                    lowLight: isLowLightEnv,
                    alive: playerAlive
                };

                if (!isFiringRange) {
                    this._updateEnemySimulation(dt, playerCtx, moveRes);

                    if (TacticalWarfare.GameModeManager && typeof TacticalWarfare.GameModeManager.update === 'function') {
                        TacticalWarfare.GameModeManager.update(dt, playerCtx);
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

            const pPos = TacticalWarfare.PlayerMovement && TacticalWarfare.PlayerMovement.position
                ? TacticalWarfare.PlayerMovement.position
                : null;

            if (TacticalWarfare.MapPropsCovers && typeof TacticalWarfare.MapPropsCovers.update === 'function') {
                TacticalWarfare.MapPropsCovers.update(dt, pPos);
            }

            if (TacticalWarfare.MapExplosivesPickups && typeof TacticalWarfare.MapExplosivesPickups.update === 'function') {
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
            const pbrFactory = this._getPbrTextureFactory();
            if (pbrFactory && typeof pbrFactory.dispose === 'function') {
                pbrFactory.dispose();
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
        TACTICAL_MAP_IDS: TACTICAL_MAP_IDS,
        DEFAULT_TACTICAL_MAP_ID: DEFAULT_TACTICAL_MAP_ID,
        DEFAULT_FIRING_RANGE_MAP_ID: DEFAULT_FIRING_RANGE_MAP_ID,
        DEFAULT_WARZONE_MAP_ID: DEFAULT_WARZONE_MAP_ID,
        PROCEDURAL_BATTLEFIELD_MAP_ID: PROCEDURAL_BATTLEFIELD_MAP_ID,
        MAX_TACTICAL_MAP_SPAN: MAX_TACTICAL_MAP_SPAN,
        COMPACT_MAP_CATALOG_FALLBACK: COMPACT_MAP_CATALOG_FALLBACK
    };

    TacticalWarfare.MainBootstrap = mainBootstrapInstance;
    TacticalWarfare.registerModule('37_main_bootstrap', moduleExport);
})(window);

/**
 * ============================================================================
 * 09_map_terrain_ground.js
 * 五張原創緊湊戰術地圖：網格座標系、多層樓板地坪、地面標線與出生點系統
 * ============================================================================
 * 支援地圖：
 * 1. firing_range (black_ops_tactical_range) : 60 × 80  (6 × 8 網格) 【黑色行動戰術評估靶場】
 * 2. zero_degree_server_vault (tactical_depot): 100 × 100 (10 × 10 網格) 【極地數據中心：零度伺服器機房】
 * 3. pier_24_rain_terminal                    : 120 × 90  (12 × 9 網格) 【暴雨貨運站：24號高架月台】
 * 4. midnight_broadcast_studio                : 110 × 110 (11 × 11 網格) 【廢棄電視台演播廳：午夜頻道】
 * 5. outpost_lone_wolf (outpost_ridge)        : 130 × 130 (13 × 13 網格) 【沙漠前線雷達哨站：孤狼陣地】
 * ============================================================================
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('09_map_terrain_ground.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    // ------------------------------------------------------------------------
    // 1. 建築與網格統一模數常數
    // ------------------------------------------------------------------------
    const ARCHITECT_CONSTRAINTS = Object.freeze({
        blockSize: 10.0,
        wallThickness: 0.4,
        floorHeight: 3.6,
        doubleHeight: 7.2,
        stairStepRise: 0.2,
        stairStepRun: 0.3,
        doorWidth: 1.2,
        doorHeight: 2.2,
        windowSillY: 1.0,
        windowWidth: 2.4,
        windowHeight: 1.8,
        parapetHeight: 1.2,
        railHeight: 1.1
    });

    const MAP_CATALOG = Object.freeze({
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
            floorHex: 0x363430,
            roughness: 0.92,
            metalness: 0.04,
            surfaceType: 'asphalt',
            playerSpawn: { x: 55.0, y: 0.0, z: 10.0, yaw: Math.PI }
        },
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
            floorHex: 0x262a2e,
            roughness: 0.72,
            metalness: 0.14,
            surfaceType: 'concrete',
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
            floorHex: 0x1f262e,
            roughness: 0.45,
            metalness: 0.35,
            surfaceType: 'metal',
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
            floorHex: 0x23272c,
            roughness: 0.24,
            metalness: 0.42,
            surfaceType: 'concrete',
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
            floorHex: 0x2e3136,
            roughness: 0.58,
            metalness: 0.12,
            surfaceType: 'concrete',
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
            floorHex: 0x7c6d58,
            roughness: 0.92,
            metalness: 0.04,
            surfaceType: 'gravel',
            playerSpawn: { x: 65.0, y: 0.0, z: 8.0, yaw: Math.PI }
        }
    });

    const DISTRICT_TYPES = Object.freeze({
        RUINS_MAIN_AVENUE: 'ruins_main_avenue',
        RUINS_COLLAPSED_APARTMENT: 'ruins_collapsed_apartment',
        RUINS_BOMBED_PLAZA: 'ruins_bombed_plaza',
        RUINS_PERIMETER_BARRICADE: 'ruins_perimeter_barricade',
        RANGE_GALLERY: 'range_shooting_gallery',
        RANGE_CORRIDOR: 'range_observation_corridor',
        RANGE_KILLHOUSE: 'range_cqb_killhouse',
        RANGE_AGILITY: 'range_agility_course',
        SERVER_COOLING_CORE: 'server_cooling_core',
        SERVER_ARRAY: 'server_rack_array',
        SERVER_CATWALK: 'server_upper_catwalk',
        SERVER_SPAWN_LOBBY: 'server_security_lobby',
        SERVER_MAINTENANCE: 'server_pipe_corridor',
        PIER_RAIL_YARD: 'pier_dual_rail_yard',
        PIER_NORTH_PLATFORM: 'pier_north_platform_warehouse',
        PIER_SOUTH_CONTAINER: 'pier_south_container_gantry',
        PIER_TERMINAL_PLAZA: 'pier_terminal_plaza',
        STUDIO_MAIN_STAGE: 'studio_main_news_stage',
        STUDIO_RING_HALL: 'studio_ring_corridor',
        STUDIO_NEWSROOM: 'studio_newsroom_cubicles',
        STUDIO_BACKSTAGE: 'studio_makeup_prop_storage',
        STUDIO_LOBBY: 'studio_entrance_security',
        OUTPOST_RADAR_HQ: 'outpost_central_radar_hq',
        OUTPOST_PATROL_YARD: 'outpost_patrol_twall_yard',
        OUTPOST_GARAGE: 'outpost_vehicle_workshop',
        OUTPOST_BARRACKS: 'outpost_medical_barracks',
        OUTPOST_AMMO_GEN: 'outpost_ammo_generator',
        OUTPOST_HELIPAD: 'outpost_helipad',
        OUTPOST_PERIMETER: 'outpost_perimeter_wall'
    });

    const TERRAIN_CONFIG = Object.freeze({
        blockSize: 10.0,
        defaultMapId: 'warzone_urban_ruins'
    });

    const LANDMARK_SPECS = Object.freeze({});
    const WEST_TUNNEL_LAYOUT = Object.freeze({});

    function clamp(val, minVal, maxVal) {
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function normalizeMapId(rawId) {
        const key = String(rawId || '').trim().toLowerCase();
        if (!key || key === 'warzone_urban_ruins' || key === 'urban_ruins' || key === 'warzone_ruins' || key === 'warzone_ruined_street' || key === 'modern_warfare_ruins') {
            return 'warzone_urban_ruins';
        }
        if (key === 'firing_range' || key === 'black_ops_tactical_range') {
            return 'firing_range';
        }
        if (key === 'zero_degree_server_vault' || key === 'tactical_depot' || key === 'server_vault') {
            return 'zero_degree_server_vault';
        }
        if (key === 'pier_24_rain_terminal' || key === 'pier_24' || key === 'rain_terminal') {
            return 'pier_24_rain_terminal';
        }
        if (key === 'midnight_broadcast_studio' || key === 'broadcast_studio') {
            return 'midnight_broadcast_studio';
        }
        if (key === 'outpost_lone_wolf' || key === 'outpost_ridge' || key === 'lone_wolf') {
            return 'outpost_lone_wolf';
        }
        return 'warzone_urban_ruins';
    }

    function classifyGridCell(gx, gz, mapId) {
        const id = normalizeMapId(mapId);

        if (id === 'warzone_urban_ruins') {
            if (gx === 0 || gx === 10 || gz === 0 || gz === 10) return DISTRICT_TYPES.RUINS_PERIMETER_BARRICADE;
            if (gx >= 3 && gx <= 7 && gz >= 4 && gz <= 6) return DISTRICT_TYPES.RUINS_BOMBED_PLAZA;
            if (gx >= 4 && gx <= 6) return DISTRICT_TYPES.RUINS_MAIN_AVENUE;
            return DISTRICT_TYPES.RUINS_COLLAPSED_APARTMENT;
        }

        if (id === 'firing_range') {
            if (gx <= 1) return DISTRICT_TYPES.RANGE_GALLERY;
            if (gx === 2) return DISTRICT_TYPES.RANGE_CORRIDOR;
            if (gz <= 4) return DISTRICT_TYPES.RANGE_KILLHOUSE;
            return DISTRICT_TYPES.RANGE_AGILITY;
        }

        if (id === 'zero_degree_server_vault') {
            if (gz === 0 || gz === 9) return DISTRICT_TYPES.SERVER_SPAWN_LOBBY;
            if (gx === 0 || gx === 9) return DISTRICT_TYPES.SERVER_MAINTENANCE;
            if (gx >= 4 && gx <= 5 && gz >= 4 && gz <= 5) return DISTRICT_TYPES.SERVER_COOLING_CORE;
            return DISTRICT_TYPES.SERVER_ARRAY;
        }

        if (id === 'pier_24_rain_terminal') {
            if (gx === 0 || gx === 11) return DISTRICT_TYPES.PIER_TERMINAL_PLAZA;
            if (gz >= 3 && gz <= 5) return DISTRICT_TYPES.PIER_RAIL_YARD;
            if (gz <= 2) return DISTRICT_TYPES.PIER_NORTH_PLATFORM;
            return DISTRICT_TYPES.PIER_SOUTH_CONTAINER;
        }

        if (id === 'midnight_broadcast_studio') {
            if (gx >= 4 && gx <= 6 && gz >= 4 && gz <= 6) return DISTRICT_TYPES.STUDIO_MAIN_STAGE;
            if (gx >= 3 && gx <= 7 && gz >= 3 && gz <= 7) return DISTRICT_TYPES.STUDIO_RING_HALL;
            if (gx >= 3 && gx <= 7 && (gz <= 2 || gz >= 8)) return DISTRICT_TYPES.STUDIO_LOBBY;
            if (gz <= 4) return DISTRICT_TYPES.STUDIO_NEWSROOM;
            return DISTRICT_TYPES.STUDIO_BACKSTAGE;
        }

        // outpost_lone_wolf (13 x 13)
        if (gx === 0 || gx === 12 || gz === 0 || gz === 12) return DISTRICT_TYPES.OUTPOST_PERIMETER;
        if (gx >= 5 && gx <= 7 && gz >= 5 && gz <= 7) return DISTRICT_TYPES.OUTPOST_RADAR_HQ;
        if (gx >= 3 && gx <= 9 && gz >= 3 && gz <= 9) return DISTRICT_TYPES.OUTPOST_PATROL_YARD;
        if (gx <= 2 && gz <= 3) return DISTRICT_TYPES.OUTPOST_GARAGE;
        if (gx >= 10 && gz <= 3) return DISTRICT_TYPES.OUTPOST_BARRACKS;
        if (gx <= 2 && gz >= 9) return DISTRICT_TYPES.OUTPOST_AMMO_GEN;
        if (gx >= 10 && gz >= 9) return DISTRICT_TYPES.OUTPOST_HELIPAD;
        return DISTRICT_TYPES.OUTPOST_PATROL_YARD;
    }

    function getBlockMetadata(gx, gz, mapId) {
        const id = normalizeMapId(mapId);
        const spec = MAP_CATALOG[id] || MAP_CATALOG.firing_range;
        const clampedGx = clamp(Math.floor(gx), 0, spec.gridCols - 1);
        const clampedGz = clamp(Math.floor(gz), 0, spec.gridRows - 1);
        const size = spec.blockSize;
        const minX = clampedGx * size;
        const minZ = clampedGz * size;
        return {
            mapId: id,
            gx: clampedGx,
            gz: clampedGz,
            district: classifyGridCell(clampedGx, clampedGz, id),
            minX: minX,
            maxX: minX + size,
            minZ: minZ,
            maxZ: minZ + size,
            centerX: minX + size * 0.5,
            centerZ: minZ + size * 0.5
        };
    }

    // ------------------------------------------------------------------------
    // 2. 程序化地坪與標線貼圖輔助（免外部貼圖，低記憶體佔用）
    // ------------------------------------------------------------------------
    function createGridFloorTexture(THREE, spec, disposables) {
        const doc = global.document;
        if (!doc) return null;

        const canvas = doc.createElement('canvas');
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const baseColor = '#' + spec.floorHex.toString(16).padStart(6, '0');
        ctx.fillStyle = baseColor;
        ctx.fillRect(0, 0, 512, 512);

        // 微細噪點質感
        for (let i = 0; i < 1800; i += 1) {
            const px = (i * 73) % 512;
            const py = (i * 139) % 512;
            ctx.fillStyle = (i % 2 === 0) ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
            ctx.fillRect(px, py, 2, 2);
        }

        if (spec.id === 'warzone_urban_ruins') {
            // 寫實柏油碎石、泥沙積塵與不規則龜裂（無 Roblox 網格線）
            for (let i = 0; i < 4200; i += 1) {
                const px = (i * 97 + (i % 17) * 13) % 512;
                const py = (i * 151 + (i % 23) * 19) % 512;
                const sz = (i % 3) + 1;
                if (i % 5 === 0) {
                    ctx.fillStyle = 'rgba(122, 110, 93, 0.09)'; // 沙塵斑塊
                } else if (i % 2 === 0) {
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)'; // 碎石顆粒
                } else {
                    ctx.fillStyle = 'rgba(18, 17, 15, 0.11)'; // 柏油暗斑
                }
                ctx.fillRect(px, py, sz, sz);
            }
            // 細微柏油裂縫
            ctx.strokeStyle = 'rgba(20, 19, 17, 0.34)';
            ctx.lineWidth = 1.5;
            for (let c = 0; c < 6; c += 1) {
                let cx = ((c * 89 + 40) % 440) + 36;
                let cy = ((c * 137 + 20) % 440) + 36;
                ctx.beginPath();
                ctx.moveTo(cx, cy);
                for (let step = 0; step < 6; step += 1) {
                    cx += (((c + step) * 37) % 34) - 17;
                    cy += (((c * 3 + step) * 29) % 34) - 12;
                    ctx.lineTo(cx, cy);
                }
                ctx.stroke();
            }
        } else {
            // 10×10 區塊分割線與 2.0 單位子網格暗線
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
            ctx.lineWidth = 1;
            const subStep = 512 / 5;
            for (let s = 1; s < 5; s += 1) {
                const p = Math.round(s * subStep);
                ctx.beginPath();
                ctx.moveTo(p, 0);
                ctx.lineTo(p, 512);
                ctx.stroke();

                ctx.beginPath();
                ctx.moveTo(0, p);
                ctx.lineTo(512, p);
                ctx.stroke();
            }

            ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
            ctx.lineWidth = 2;
            ctx.strokeRect(1.5, 1.5, 509, 509);
        }

        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(spec.gridCols, spec.gridRows);
        tex.anisotropy = 8;
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        } else if (THREE.sRGBEncoding) {
            tex.encoding = THREE.sRGBEncoding;
        }
        tex.needsUpdate = true;
        if (disposables) disposables.push(tex);
        return tex;
    }

    function createDistanceLineTexture(THREE, labelText, disposables) {
        const doc = global.document;
        if (!doc) return null;

        const canvas = doc.createElement('canvas');
        canvas.width = 512;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.clearRect(0, 0, 512, 64);
        ctx.fillStyle = 'rgba(236, 240, 241, 0.88)';
        ctx.fillRect(0, 28, 512, 6);

        ctx.font = 'bold 24px monospace';
        ctx.fillStyle = 'rgba(245, 200, 75, 0.95)';
        ctx.textAlign = 'left';
        ctx.fillText(labelText, 16, 22);
        ctx.textAlign = 'right';
        ctx.fillText(labelText, 496, 22);

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.needsUpdate = true;
        if (disposables) disposables.push(tex);
        return tex;
    }

    function createHelipadMarkTexture(THREE, disposables) {
        const doc = global.document;
        if (!doc) return null;

        const canvas = doc.createElement('canvas');
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#4e4c47';
        ctx.fillRect(0, 0, 512, 512);

        // 黃黑警示外框
        ctx.strokeStyle = '#d9a438';
        ctx.lineWidth = 18;
        ctx.strokeRect(20, 20, 472, 472);

        // 白色圓環與大型 H 標誌
        ctx.strokeStyle = '#f2f3f0';
        ctx.lineWidth = 16;
        ctx.beginPath();
        ctx.arc(256, 256, 175, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#f2f3f0';
        ctx.fillRect(184, 150, 32, 212);
        ctx.fillRect(296, 150, 32, 212);
        ctx.fillRect(184, 240, 144, 32);

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.needsUpdate = true;
        if (disposables) disposables.push(tex);
        return tex;
    }

    // ------------------------------------------------------------------------
    // 3. MapTerrainGround 主類別（專責地面、樓板與網格分區建模）
    // ------------------------------------------------------------------------
    class MapTerrainGround {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.buildings = null;
            this.pbrFactory = null;

            // 依要求：先專注地圖純建模，預設關閉 05 物理碰撞註冊（後續接 05 時設為 true 即可）
            this.enablePhysicsColliders = false;

            this.currentMapId = 'warzone_urban_ruins';
            this.rootGroup = null;
            this.groundMesh = null;
            this.groundGeometry = null;

            this.platformMeshes = [];
            this.perimeterMeshes = [];
            this.tunnelSegments = [];
            this.spawnPoints = [];
            this.gridBlocks = [];
            this.registeredColliderIds = [];
            this.heightmap = null;

            this._disposables = [];
            this._unsubscribers = [];
        }

        _resolveMapId(optsMapId) {
            if (optsMapId) {
                return normalizeMapId(optsMapId);
            }
            if (GameState && typeof GameState.get === 'function') {
                if (GameState.get('match.isFiringRange', false)) {
                    return 'firing_range';
                }
                const stored = GameState.get('world.mapId', '');
                if (stored) {
                    return normalizeMapId(stored);
                }
            }
            return 'warzone_urban_ruins';
        }

        _resolvePbrFactory(explicitFactory) {
            if (explicitFactory) return explicitFactory;
            return TacticalWarfare.PbrTextureFactory || TacticalWarfare.TextureFactory || null;
        }

        _getPbrMaterial(presetName, customOpts, fallbackHex, fallbackRough, fallbackMetal) {
            const THREE = global.THREE;
            if (this.pbrFactory && typeof this.pbrFactory.getMaterial === 'function') {
                try {
                    const mat = this.pbrFactory.getMaterial(presetName, customOpts || {});
                    if (mat) return mat;
                } catch (_err) {
                    // 回退標準 PBR 材質
                }
            }
            const mat = new THREE.MeshStandardMaterial({
                color: fallbackHex !== undefined ? fallbackHex : 0x33373d,
                roughness: typeof fallbackRough === 'number' ? fallbackRough : 0.75,
                metalness: typeof fallbackMetal === 'number' ? fallbackMetal : 0.15
            });
            this._disposables.push(mat);
            return mat;
        }

        init(options) {
            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.buildings = opts.buildings || TacticalWarfare.MapBuildings || null;
            this.pbrFactory = this._resolvePbrFactory(opts.pbrFactory || opts.textureFactory);

            if (typeof opts.enablePhysicsColliders === 'boolean') {
                this.enablePhysicsColliders = opts.enablePhysicsColliders;
            }

            if (!this.scene) {
                throw new Error('09_map_terrain_ground.js 缺少 Three.js scene');
            }

            const targetId = this._resolveMapId(opts.mapId);
            this.setMap(targetId, opts);

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        _bindEvents() {
            if (!EventBus) return;

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this.setMap(this._resolveMapId(null));
                    })
                );
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(
                    EventBus.on(Events.STATE_CHANGED, (payload) => {
                        if (!payload) return;
                        if (payload.path === 'world.mapId' || payload.path === 'match.isFiringRange') {
                            const nextId = this._resolveMapId(null);
                            if (nextId !== this.currentMapId) {
                                this.setMap(nextId);
                            }
                        }
                    })
                );
            }
        }

        setMap(mapId) {
            const THREE = global.THREE;
            const resolvedId = normalizeMapId(mapId);
            this.currentMapId = resolvedId;

            this.clear();

            const spec = MAP_CATALOG[resolvedId] || MAP_CATALOG.firing_range;
            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'MapGround_' + spec.id;
            this.scene.add(this.rootGroup);

            this._buildGridBlockRegistry(spec);
            this._buildBaseFloorSlab(spec);

            if (resolvedId === 'warzone_urban_ruins') {
                this._buildWarzoneUrbanRuinsGroundDetails(spec);
            } else if (resolvedId === 'firing_range') {
                this._buildBlackOpsRangeGroundDetails(spec);
            } else if (resolvedId === 'zero_degree_server_vault') {
                this._buildServerVaultGroundDetails(spec);
            } else if (resolvedId === 'pier_24_rain_terminal') {
                this._buildPier24GroundDetails(spec);
            } else if (resolvedId === 'midnight_broadcast_studio') {
                this._buildBroadcastStudioGroundDetails(spec);
            } else if (resolvedId === 'outpost_lone_wolf') {
                this._buildOutpostLoneWolfGroundDetails(spec);
            }

            this._populateSpawnPointsForMap(resolvedId);
            return this;
        }

        _buildGridBlockRegistry(spec) {
            const list = [];
            for (let gz = 0; gz < spec.gridRows; gz += 1) {
                for (let gx = 0; gx < spec.gridCols; gx += 1) {
                    list.push(getBlockMetadata(gx, gz, spec.id));
                }
            }
            this.gridBlocks = list;
            return list;
        }

        _buildBaseFloorSlab(spec) {
            const THREE = global.THREE;
            const geo = new THREE.PlaneGeometry(spec.width, spec.depth, 1, 1);
            geo.rotateX(-Math.PI * 0.5);
            this._disposables.push(geo);

            const gridTex = createGridFloorTexture(THREE, spec, this._disposables);
            const mat = new THREE.MeshStandardMaterial({
                color: gridTex ? 0xffffff : spec.floorHex,
                map: gridTex || null,
                roughness: spec.roughness,
                metalness: spec.metalness
            });
            this._disposables.push(mat);

            const mesh = new THREE.Mesh(geo, mat);
            mesh.name = 'BaseFloor_' + spec.id;
            // 座標原點對齊 (0, 0, 0) ~ (width, 0, depth)
            mesh.position.set(spec.width * 0.5, 0.0, spec.depth * 0.5);
            mesh.receiveShadow = true;
            mesh.castShadow = false;

            this.groundGeometry = geo;
            this.groundMesh = mesh;
            this.rootGroup.add(mesh);
        }

        _addFloorOverlayPlane(name, centerX, y, centerZ, w, d, colorHex, roughness, metalness, customMap) {
            const THREE = global.THREE;
            const geo = new THREE.PlaneGeometry(w, d, 1, 1);
            geo.rotateX(-Math.PI * 0.5);
            this._disposables.push(geo);

            const mat = new THREE.MeshStandardMaterial({
                color: customMap ? 0xffffff : colorHex,
                map: customMap || null,
                roughness: typeof roughness === 'number' ? roughness : 0.7,
                metalness: typeof metalness === 'number' ? metalness : 0.15,
                transparent: Boolean(customMap),
                polygonOffset: true,
                polygonOffsetFactor: -1,
                polygonOffsetUnits: -1
            });
            this._disposables.push(mat);

            const mesh = new THREE.Mesh(geo, mat);
            mesh.name = name;
            mesh.position.set(centerX, y, centerZ);
            mesh.receiveShadow = true;
            this.platformMeshes.push(mesh);
            this.rootGroup.add(mesh);
            return mesh;
        }

        _addElevatedSlab(name, centerX, topY, centerZ, w, thickness, d, colorHex, roughness, metalness) {
            const THREE = global.THREE;
            const geo = new THREE.BoxGeometry(w, thickness, d);
            this._disposables.push(geo);

            const mat = new THREE.MeshStandardMaterial({
                color: colorHex,
                roughness: typeof roughness === 'number' ? roughness : 0.65,
                metalness: typeof metalness === 'number' ? metalness : 0.25,
                polygonOffset: true,
                polygonOffsetFactor: 1,
                polygonOffsetUnits: 1
            });
            this._disposables.push(mat);

            const mesh = new THREE.Mesh(geo, mat);
            mesh.name = name;
            mesh.position.set(centerX, topY - thickness * 0.5, centerZ);
            mesh.receiveShadow = true;
            mesh.castShadow = true;
            this.platformMeshes.push(mesh);
            this.rootGroup.add(mesh);
            return mesh;
        }

        // --------------------------------------------------------------------
        // --------------------------------------------------------------------
        // 地圖主戰場：【戰火廢墟城鎮：斷垣殘壁街區】地坪細節（110 × 110）
        // --------------------------------------------------------------------
        _buildWarzoneUrbanRuinsGroundDetails() {
            // 中央主幹道龜裂柏油路面（X: 43~67, Z: 2~108）
            this._addFloorOverlayPlane('RuinsMainAsphaltRoad', 55.0, 0.004, 55.0, 24.0, 106.0, 0x2b2a27, 0.94, 0.03, null);

            // 東西兩側人行道破損混凝土鋪面（X: 38~43 與 X: 67~72）
            this._addFloorOverlayPlane('RuinsWestSidewalk', 40.5, 0.008, 55.0, 5.0, 106.0, 0x4b4842, 0.92, 0.04, null);
            this._addFloorOverlayPlane('RuinsEastSidewalk', 69.5, 0.008, 55.0, 5.0, 106.0, 0x4b4842, 0.92, 0.04, null);

            // 褪色車道雙黃線（分段斷裂模擬戰火磨損）
            const dashZs = [14, 24, 34, 44, 66, 76, 86, 96];
            for (let i = 0; i < dashZs.length; i += 1) {
                this._addFloorOverlayPlane('RuinsYellowLineL_' + i, 54.75, 0.011, dashZs[i], 0.18, 6.2, 0x8c7332, 0.88, 0.04, null);
                this._addFloorOverlayPlane('RuinsYellowLineR_' + i, 55.25, 0.011, dashZs[i], 0.18, 6.2, 0x8c7332, 0.88, 0.04, null);
            }

            // 中央砲擊廣場焦黑彈坑積塵區（X: 36~74, Z: 46~64）
            this._addFloorOverlayPlane('RuinsBombedPlazaDust', 55.0, 0.006, 55.0, 38.0, 18.0, 0x3b3630, 0.96, 0.02, null);
        }

        // 地圖 0：【黑色行動戰術評估靶場】地坪細節（60 × 80）
        // --------------------------------------------------------------------
        _buildBlackOpsRangeGroundDetails() {
            const THREE = global.THREE;

            // 西側 50 公尺核心射擊靶道區（X: 0~20, Z: 20~60）距離標線：10M ~ 50M
            const markers = [
                { z: 20.0, label: '10M' },
                { z: 30.0, label: '20M' },
                { z: 40.0, label: '30M' },
                { z: 50.0, label: '40M' },
                { z: 60.0, label: '50M' }
            ];
            for (let i = 0; i < markers.length; i += 1) {
                const m = markers[i];
                const tex = createDistanceLineTexture(THREE, m.label, this._disposables);
                this._addFloorOverlayPlane(
                    'RangeDistanceMark_' + m.label,
                    10.0,
                    0.008,
                    m.z,
                    18.4,
                    1.1,
                    0xffffff,
                    0.5,
                    0.1,
                    tex
                );
            }

            // 中央觀察長廊（X: 20~30, Z: 0~80）地面導引中線
            this._addFloorOverlayPlane('CentralCorridorFloor', 25.0, 0.004, 40.0, 9.2, 79.2, 0x2f343a, 0.65, 0.2, null);

            // 東側 CQB 模擬屋（X: 30~60, Z: 0~50）防滑膠合板模組化地坪
            this._addFloorOverlayPlane('KillhouseFloorZone', 45.0, 0.004, 25.0, 29.2, 49.2, 0x2a2723, 0.82, 0.08, null);

            // 東南側身法測試場（X: 30~60, Z: 50~80）黃黑安全測試區地坪
            this._addFloorOverlayPlane('AgilityTestFloorZone', 45.0, 0.004, 65.0, 29.2, 29.2, 0x24292e, 0.68, 0.22, null);
        }

        // --------------------------------------------------------------------
        // 地圖 1：【極地數據中心：零度伺服器機房】地坪細節（100 × 100）
        // --------------------------------------------------------------------
        _buildServerVaultGroundDetails() {
            // 中央反應冷卻井底座（Grid [4,4],[5,4],[4,5],[5,5] -> X: 40~60, Z: 40~60）
            this._addFloorOverlayPlane('ServerCoolingCorePad', 50.0, 0.006, 50.0, 18.0, 18.0, 0x162b38, 0.35, 0.55, null);

            // 二層高空鋼格柵維修天橋（Y = 3.6，覆蓋 [2, 1~8]、[7, 1~8]、[2~7, 2]、[2~7, 7]）
            this._addElevatedSlab('ServerCatwalkWest', 25.0, 3.6, 50.0, 2.4, 0.16, 80.0, 0x3b4652, 0.45, 0.72);
            this._addElevatedSlab('ServerCatwalkEast', 75.0, 3.6, 50.0, 2.4, 0.16, 80.0, 0x3b4652, 0.45, 0.72);
            this._addElevatedSlab('ServerCatwalkNorth', 50.0, 3.6, 25.0, 52.4, 0.16, 2.4, 0x3b4652, 0.45, 0.72);
            this._addElevatedSlab('ServerCatwalkSouth', 50.0, 3.6, 75.0, 52.4, 0.16, 2.4, 0x3b4652, 0.45, 0.72);
        }

        // --------------------------------------------------------------------
        // 地圖 2：【暴雨貨運站：24號高架月台】地坪細節（120 × 90）
        // --------------------------------------------------------------------
        _buildPier24GroundDetails() {
            // 北側 1 號高架混凝土月台（Grid [1~10, 0~2] -> X: 10~110, Z: 0~30，高出路軌 1.2 單位）
            this._addElevatedSlab('PierNorthPlatform', 60.0, 1.2, 15.0, 100.0, 1.2, 30.0, 0x3a3e44, 0.52, 0.18);

            // 中央雙軌碎石路軌交火帶（Grid [1~10, 3~5] -> X: 10~110, Z: 30~60）
            this._addFloorOverlayPlane('PierRailGravelBed', 60.0, 0.005, 45.0, 100.0, 30.0, 0x2d2b28, 0.92, 0.06, null);

            // 兩組鐵軌鋼軌條（Z = 35 與 Z = 55）
            this._addElevatedSlab('PierTrack1NorthRail', 60.0, 0.14, 34.25, 100.0, 0.14, 0.15, 0x626870, 0.35, 0.85);
            this._addElevatedSlab('PierTrack1SouthRail', 60.0, 0.14, 35.75, 100.0, 0.14, 0.15, 0x626870, 0.35, 0.85);
            this._addElevatedSlab('PierTrack2NorthRail', 60.0, 0.14, 54.25, 100.0, 0.14, 0.15, 0x626870, 0.35, 0.85);
            this._addElevatedSlab('PierTrack2SouthRail', 60.0, 0.14, 55.75, 100.0, 0.14, 0.15, 0x626870, 0.35, 0.85);
        }

        // --------------------------------------------------------------------
        // 地圖 3：【廢棄電視台演播廳：午夜頻道】地坪細節（110 × 110）
        // --------------------------------------------------------------------
        _buildBroadcastStudioGroundDetails() {
            // 中央 1 號主新聞演播廳（Grid [4~6, 4~6] -> X: 40~70, Z: 40~70）深色攝影棚地坪
            this._addFloorOverlayPlane('StudioMainStageFloor', 55.0, 0.006, 55.0, 30.0, 30.0, 0x1d2026, 0.42, 0.25, null);

            // 北側二樓總導播控制室懸掛樓板（Grid [5,3] -> X: 50~60, Z: 30~40, Y = 3.6）
            this._addElevatedSlab('StudioControlRoomDeck', 55.0, 3.6, 35.0, 12.0, 0.25, 8.0, 0x363b42, 0.5, 0.3);
        }

        // --------------------------------------------------------------------
        // 地圖 4：【沙漠前線雷達哨站：孤狼陣地】地坪細節（130 × 130）
        // --------------------------------------------------------------------
        _buildOutpostLoneWolfGroundDetails(spec) {
            const THREE = global.THREE;

            // 中央硬化砂石巡邏廣場（X: 30~100, Z: 30~100）
            this._addFloorOverlayPlane('OutpostCentralYard', 65.0, 0.005, 65.0, 70.0, 70.0, 0x6c6150, 0.88, 0.05, null);

            // 東南直升機起降坪（Grid [10~12, 9~12] -> 24 × 24 硬化混凝土停機坪）
            const helipadTex = createHelipadMarkTexture(THREE, this._disposables);
            this._addFloorOverlayPlane('OutpostHelipadConcrete', 114.0, 0.012, 110.0, 24.0, 24.0, 0x55534e, 0.78, 0.08, helipadTex);
        }

        // --------------------------------------------------------------------
        // 出生點配置（Player + Enemy 波次刷新安全座標）
        // --------------------------------------------------------------------
        _populateSpawnPointsForMap(mapId) {
            const list = [];

            if (mapId === 'warzone_urban_ruins') {
                list.push(
                    { x: 55.0, y: 0.0, z: 98.0, sector: DISTRICT_TYPES.RUINS_MAIN_AVENUE },
                    { x: 42.0, y: 0.0, z: 92.0, sector: DISTRICT_TYPES.RUINS_MAIN_AVENUE },
                    { x: 68.0, y: 0.0, z: 92.0, sector: DISTRICT_TYPES.RUINS_MAIN_AVENUE },
                    { x: 26.0, y: 0.0, z: 76.0, sector: DISTRICT_TYPES.RUINS_COLLAPSED_APARTMENT },
                    { x: 84.0, y: 0.0, z: 76.0, sector: DISTRICT_TYPES.RUINS_COLLAPSED_APARTMENT },
                    { x: 26.0, y: 3.6, z: 76.0, sector: DISTRICT_TYPES.RUINS_COLLAPSED_APARTMENT },
                    { x: 84.0, y: 3.6, z: 76.0, sector: DISTRICT_TYPES.RUINS_COLLAPSED_APARTMENT },
                    { x: 26.0, y: 0.0, z: 34.0, sector: DISTRICT_TYPES.RUINS_COLLAPSED_APARTMENT },
                    { x: 84.0, y: 0.0, z: 34.0, sector: DISTRICT_TYPES.RUINS_COLLAPSED_APARTMENT },
                    { x: 55.0, y: 0.0, z: 58.0, sector: DISTRICT_TYPES.RUINS_BOMBED_PLAZA }
                );
            } else if (mapId === 'firing_range') {
                list.push(
                    { x: 35.0, y: 0.0, z: 45.0, sector: DISTRICT_TYPES.RANGE_KILLHOUSE },
                    { x: 52.0, y: 0.0, z: 45.0, sector: DISTRICT_TYPES.RANGE_KILLHOUSE },
                    { x: 36.0, y: 0.0, z: 34.0, sector: DISTRICT_TYPES.RANGE_KILLHOUSE },
                    { x: 46.0, y: 0.0, z: 24.0, sector: DISTRICT_TYPES.RANGE_KILLHOUSE },
                    { x: 54.0, y: 1.8, z: 32.0, sector: DISTRICT_TYPES.RANGE_KILLHOUSE },
                    { x: 36.0, y: 0.0, z: 14.0, sector: DISTRICT_TYPES.RANGE_KILLHOUSE },
                    { x: 54.0, y: 0.0, z: 14.0, sector: DISTRICT_TYPES.RANGE_KILLHOUSE },
                    { x: 45.0, y: 0.0, z: 55.0, sector: DISTRICT_TYPES.RANGE_AGILITY },
                    { x: 45.0, y: 0.0, z: 65.0, sector: DISTRICT_TYPES.RANGE_AGILITY }
                );
            } else if (mapId === 'zero_degree_server_vault') {
                list.push(
                    { x: 50.0, y: 0.0, z: 92.0, sector: DISTRICT_TYPES.SERVER_SPAWN_LOBBY },
                    { x: 25.0, y: 0.0, z: 92.0, sector: DISTRICT_TYPES.SERVER_SPAWN_LOBBY },
                    { x: 75.0, y: 0.0, z: 92.0, sector: DISTRICT_TYPES.SERVER_SPAWN_LOBBY },
                    { x: 5.0,  y: 0.0, z: 50.0, sector: DISTRICT_TYPES.SERVER_MAINTENANCE },
                    { x: 95.0, y: 0.0, z: 50.0, sector: DISTRICT_TYPES.SERVER_MAINTENANCE },
                    { x: 36.0, y: 0.0, z: 50.0, sector: DISTRICT_TYPES.SERVER_COOLING_CORE },
                    { x: 64.0, y: 0.0, z: 50.0, sector: DISTRICT_TYPES.SERVER_COOLING_CORE },
                    { x: 25.0, y: 3.6, z: 50.0, sector: DISTRICT_TYPES.SERVER_CATWALK },
                    { x: 75.0, y: 3.6, z: 50.0, sector: DISTRICT_TYPES.SERVER_CATWALK }
                );
            } else if (mapId === 'pier_24_rain_terminal') {
                list.push(
                    { x: 114.0, y: 0.0, z: 45.0, sector: DISTRICT_TYPES.PIER_TERMINAL_PLAZA },
                    { x: 114.0, y: 0.0, z: 20.0, sector: DISTRICT_TYPES.PIER_TERMINAL_PLAZA },
                    { x: 114.0, y: 0.0, z: 72.0, sector: DISTRICT_TYPES.PIER_TERMINAL_PLAZA },
                    { x: 60.0,  y: 0.0, z: 45.0, sector: DISTRICT_TYPES.PIER_RAIL_YARD },
                    { x: 35.0,  y: 1.2, z: 22.0, sector: DISTRICT_TYPES.PIER_NORTH_PLATFORM },
                    { x: 85.0,  y: 1.2, z: 22.0, sector: DISTRICT_TYPES.PIER_NORTH_PLATFORM },
                    { x: 40.0,  y: 0.0, z: 75.0, sector: DISTRICT_TYPES.PIER_SOUTH_CONTAINER },
                    { x: 80.0,  y: 0.0, z: 75.0, sector: DISTRICT_TYPES.PIER_SOUTH_CONTAINER }
                );
            } else if (mapId === 'midnight_broadcast_studio') {
                list.push(
                    { x: 55.0, y: 0.0, z: 98.0, sector: DISTRICT_TYPES.STUDIO_LOBBY },
                    { x: 35.0, y: 0.0, z: 95.0, sector: DISTRICT_TYPES.STUDIO_LOBBY },
                    { x: 75.0, y: 0.0, z: 95.0, sector: DISTRICT_TYPES.STUDIO_LOBBY },
                    { x: 15.0, y: 0.0, z: 25.0, sector: DISTRICT_TYPES.STUDIO_NEWSROOM },
                    { x: 95.0, y: 0.0, z: 25.0, sector: DISTRICT_TYPES.STUDIO_NEWSROOM },
                    { x: 15.0, y: 0.0, z: 85.0, sector: DISTRICT_TYPES.STUDIO_BACKSTAGE },
                    { x: 95.0, y: 0.0, z: 85.0, sector: DISTRICT_TYPES.STUDIO_BACKSTAGE },
                    { x: 55.0, y: 0.0, z: 55.0, sector: DISTRICT_TYPES.STUDIO_MAIN_STAGE }
                );
            } else {
                // outpost_lone_wolf (130 × 130)
                list.push(
                    { x: 65.0,  y: 0.0, z: 122.0, sector: DISTRICT_TYPES.OUTPOST_PERIMETER },
                    { x: 35.0,  y: 0.0, z: 118.0, sector: DISTRICT_TYPES.OUTPOST_PERIMETER },
                    { x: 95.0,  y: 0.0, z: 118.0, sector: DISTRICT_TYPES.OUTPOST_PERIMETER },
                    { x: 18.0,  y: 0.0, z: 22.0,  sector: DISTRICT_TYPES.OUTPOST_GARAGE },
                    { x: 112.0, y: 0.0, z: 22.0,  sector: DISTRICT_TYPES.OUTPOST_BARRACKS },
                    { x: 18.0,  y: 0.0, z: 108.0, sector: DISTRICT_TYPES.OUTPOST_AMMO_GEN },
                    { x: 112.0, y: 0.0, z: 108.0, sector: DISTRICT_TYPES.OUTPOST_HELIPAD },
                    { x: 65.0,  y: 3.6, z: 65.0,  sector: DISTRICT_TYPES.OUTPOST_RADAR_HQ }
                );
            }

            this.spawnPoints = list;
        }

        // --------------------------------------------------------------------
        // 公開查詢介面（完全相容 25 / 30 / 36 / 37 號模組）
        // --------------------------------------------------------------------
        getHeightAt(x, z) {
            if (this.currentMapId === 'pier_24_rain_terminal') {
                // 北側 1 號高架裝卸月台（X: 10~110, Z: 0~30）高出路軌 1.2 單位
                if (x >= 10.0 && x <= 110.0 && z >= 0.0 && z <= 30.0) {
                    return 1.2;
                }
            }
            return 0.0;
        }

        getSurfaceHeightAt(x, currentY, z) {
            const baseY = this.getHeightAt(x, z);
            if (typeof currentY !== 'number') return baseY;

            // 多層建築樓板高度支援（當角色位於上層時穩定貼合樓板，消除高度抖動）
            if (this.currentMapId === 'zero_degree_server_vault' && currentY >= 3.1) {
                const onWestCatwalk = x >= 23.6 && x <= 26.4 && z >= 10.0 && z <= 90.0;
                const onEastCatwalk = x >= 73.6 && x <= 76.4 && z >= 10.0 && z <= 90.0;
                const onNorthCatwalk = x >= 23.6 && x <= 76.4 && z >= 23.6 && z <= 26.4;
                const onSouthCatwalk = x >= 23.6 && x <= 76.4 && z >= 73.6 && z <= 76.4;
                if (onWestCatwalk || onEastCatwalk || onNorthCatwalk || onSouthCatwalk) {
                    return 3.6;
                }
            }

            if (this.currentMapId === 'midnight_broadcast_studio' && currentY >= 3.1) {
                if (x >= 49.0 && x <= 61.0 && z >= 31.0 && z <= 39.0) {
                    return 3.6;
                }
            }

            if (this.currentMapId === 'warzone_urban_ruins' && currentY >= 3.1) {
                const inSW = x >= 16.0 && x <= 36.0 && z >= 22.0 && z <= 46.0;
                const inNW = x >= 16.0 && x <= 36.0 && z >= 64.0 && z <= 88.0;
                const inSE = x >= 74.0 && x <= 94.0 && z >= 22.0 && z <= 46.0;
                const inNE = x >= 74.0 && x <= 94.0 && z >= 64.0 && z <= 88.0;
                if (inSW || inNW || inSE || inNE) {
                    return 3.6;
                }
            }

            if (this.currentMapId === 'outpost_lone_wolf') {
                if (x >= 50.0 && x <= 80.0 && z >= 50.0 && z <= 80.0) {
                    if (currentY >= 6.8) return 7.2;
                    if (currentY >= 3.1) return 3.6;
                }
            }

            return baseY;
        }

        isInsideTunnel() {
            return false;
        }

        getSurfaceTypeAt() {
            const spec = MAP_CATALOG[this.currentMapId] || MAP_CATALOG.firing_range;
            return spec.surfaceType || 'concrete';
        }

        getDistrictAt(x, z) {
            const spec = MAP_CATALOG[this.currentMapId] || MAP_CATALOG.firing_range;
            const gx = Math.floor(x / spec.blockSize);
            const gz = Math.floor(z / spec.blockSize);
            return classifyGridCell(gx, gz, spec.id);
        }

        getBlockInfoAt(x, z) {
            const spec = MAP_CATALOG[this.currentMapId] || MAP_CATALOG.firing_range;
            const gx = Math.floor(x / spec.blockSize);
            const gz = Math.floor(z / spec.blockSize);
            return getBlockMetadata(gx, gz, spec.id);
        }

        getArchitectConstraints() {
            return ARCHITECT_CONSTRAINTS;
        }

        getMapSpec(mapId) {
            const id = normalizeMapId(mapId || this.currentMapId);
            return MAP_CATALOG[id] || MAP_CATALOG.firing_range;
        }

        getPlayBounds() {
            const spec = MAP_CATALOG[this.currentMapId] || MAP_CATALOG.firing_range;
            return {
                minX: 0.4,
                maxX: spec.width - 0.4,
                minZ: 0.4,
                maxZ: spec.depth - 0.4
            };
        }

        getPlayerSpawnPoint() {
            const spec = MAP_CATALOG[this.currentMapId] || MAP_CATALOG.firing_range;
            return Object.assign({}, spec.playerSpawn);
        }

        getHeightmapData() {
            return null;
        }

        getSpawnPoints() {
            return this.spawnPoints.slice();
        }

        getEnemySpawnCandidates() {
            return this.spawnPoints.slice();
        }

        getRandomSpawnPoints(count, playerPos) {
            const pool = this.spawnPoints.slice();
            for (let i = pool.length - 1; i > 0; i -= 1) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = pool[i];
                pool[i] = pool[j];
                pool[j] = tmp;
            }
            if (!playerPos || typeof playerPos.x !== 'number') {
                return pool.slice(0, count || pool.length);
            }
            const filtered = pool.filter((pt) => Math.hypot(pt.x - playerPos.x, pt.z - playerPos.z) >= 16.0);
            return (filtered.length > 0 ? filtered : pool).slice(0, count || pool.length);
        }

        clear() {
            if (this.physics && typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i += 1) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];

            for (let i = 0; i < this._disposables.length; i += 1) {
                const res = this._disposables[i];
                if (res && typeof res.dispose === 'function') {
                    res.dispose();
                }
            }
            this._disposables = [];

            if (this.rootGroup && this.scene) {
                this.scene.remove(this.rootGroup);
            }

            this.rootGroup = null;
            this.groundMesh = null;
            this.groundGeometry = null;
            this.platformMeshes = [];
            this.perimeterMeshes = [];
            this.tunnelSegments = [];
            this.spawnPoints = [];
            this.gridBlocks = [];
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i += 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clear();
            this.initialized = false;
        }
    }

    const mapTerrainGroundInstance = new MapTerrainGround();

    const moduleExport = {
        MapTerrainGroundClass: MapTerrainGround,
        instance: mapTerrainGroundInstance,
        ARCHITECT_CONSTRAINTS: ARCHITECT_CONSTRAINTS,
        MAP_CATALOG: MAP_CATALOG,
        DISTRICT_TYPES: DISTRICT_TYPES,
        LANDMARK_SPECS: LANDMARK_SPECS,
        TERRAIN_CONFIG: TERRAIN_CONFIG,
        WEST_TUNNEL_LAYOUT: WEST_TUNNEL_LAYOUT,
        normalizeMapId: normalizeMapId,
        classifyGridCell: classifyGridCell,
        getBlockMetadata: getBlockMetadata
    };

    TacticalWarfare.MapTerrainGround = mapTerrainGroundInstance;
    TacticalWarfare.registerModule('09_map_terrain_ground', moduleExport);
})(window);

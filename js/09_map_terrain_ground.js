/**
 * ============================================================================
 * 09_map_terrain_ground.js
 * 2000x2000 程式化幾何陣列戰場地表、靶場保留與高度查詢系統
 * ============================================================================
 * 職責：
 * 1. 完整保留既有室內靶場（firing_range）環氧樹脂地坪與邊界碰撞
 * 2. 完整保留舊版微型街道（warzone_ruined_street_legacy）地形與標線
 * 3. 2000x2000 大地圖只提供底層地面與地表查詢：
 *    - 不重複生成 10 號模組負責的道路、貨櫃、建築、丘陵及地下隧道
 *    - 西側高度圖與隧道座標和 10 號模組保持一致
 * 4. 提供地表／地下高度、表面類型、AABB 邊界與刷怪點查詢 API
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
    // 1. 地形與三大戰區幾何常數設定
    // ------------------------------------------------------------------------
    const TERRAIN_CONFIG = Object.freeze({
        // 2000x2000 戰區大地圖參數
        worldSize: 2000.0,
        worldHalfSize: 1000.0,
        heightmapCols: 251, // 250 格 * 8m = 2000m
        heightmapRows: 251,
        heightmapCellSize: 8.0,

        // 與 10 號建築模組一致：西側高度圖丘陵範圍 X = -1000 ~ -700
        westHillMinX: -1000.0,
        westHillMaxX: -700.0,

        // 地圖區域參考值；實際道路、港區與建築由 10 號模組生成
        centralHubMinX: -260.0,
        centralHubMaxX: 260.0,
        eastUrbanMinX: 260.0,
        eastUrbanMaxX: 1000.0,

        // 西側地下混凝土隧道規格；與 10 號模組保持一致
        tunnelFloorY: -5.6,
        tunnelCeilingY: -1.2,
        tunnelClearHeight: 4.4,
        tunnelInnerHalfWidth: 3.8,
        tunnelWallThickness: 1.2,
        tunnelRampLength: 18.0,

        // 保留：既有室內靶場參數（firing_range）
        rangeHalfWidth: 11.2,
        rangeFrontZ: 17.5,
        rangeBackZ: -43.5,

        // 保留：舊版微型街道參數（僅當明確指定 warzone_ruined_street_legacy 時啟用）
        legacyPlayHalfSize: 38.0,
        legacyGroundHalfSize: 120.0,
        legacyGridSegments: 72
    });

    // 西側地下掩體通道網（與 10 號模組 WestHillHeightmap 座標一致）
    const WEST_TUNNEL_LAYOUT = Object.freeze({
        transverseZ: [-450.0, 0.0, 450.0],
        transverseMinX: -970.0,
        transverseMaxX: -730.0,
        spineX: -850.0,
        spineMinZ: -480.0,
        spineMaxZ: 480.0
    });

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) {
            return minVal;
        }
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function smoothstep(edge0, edge1, x) {
        const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
        return t * t * (3 - 2 * t);
    }

    // ------------------------------------------------------------------------
    // 2. 地下隧道與入口斜坡查詢器（與 10 號模組座標一致）
    // ------------------------------------------------------------------------
    function evaluateTunnelPortalAndShaft(x, z) {
        const halfWidth = TERRAIN_CONFIG.tunnelInnerHalfWidth;
        const wallOut = halfWidth + TERRAIN_CONFIG.tunnelWallThickness;
        const rampLength = TERRAIN_CONFIG.tunnelRampLength;
        const floorY = TERRAIN_CONFIG.tunnelFloorY;

        const transverseZ = WEST_TUNNEL_LAYOUT.transverseZ;
        const transverseMinX = WEST_TUNNEL_LAYOUT.transverseMinX;
        const transverseMaxX = WEST_TUNNEL_LAYOUT.transverseMaxX;
        const spineX = WEST_TUNNEL_LAYOUT.spineX;
        const spineMinZ = WEST_TUNNEL_LAYOUT.spineMinZ;
        const spineMaxZ = WEST_TUNNEL_LAYOUT.spineMaxZ;

        // 1. 東西向地下隧道主體
        for (let i = 0; i < transverseZ.length; i += 1) {
            const tunnelZ = transverseZ[i];
            if (
                Math.abs(z - tunnelZ) <= halfWidth &&
                x >= transverseMinX &&
                x <= transverseMaxX
            ) {
                return {
                    kind: 'shaft',
                    floorY: floorY,
                    ceilingY: TERRAIN_CONFIG.tunnelCeilingY
                };
            }
        }

        // 2. 南北向地下主幹隧道
        if (
            Math.abs(x - spineX) <= halfWidth &&
            z >= spineMinZ &&
            z <= spineMaxZ
        ) {
            return {
                kind: 'shaft',
                floorY: floorY,
                ceilingY: TERRAIN_CONFIG.tunnelCeilingY
            };
        }

        // 3. 東西向隧道入口斜坡
        for (let i = 0; i < transverseZ.length; i += 1) {
            const tunnelZ = transverseZ[i];
            if (Math.abs(z - tunnelZ) > wallOut + 1.0) {
                continue;
            }

            // 東側出口，面向港區／中央區
            if (
                x > transverseMaxX &&
                x <= transverseMaxX + rampLength
            ) {
                const t = clamp((x - transverseMaxX) / rampLength, 0, 1);
                return {
                    kind: 'portal',
                    t: t,
                    floorY: lerp(floorY, 0.0, t)
                };
            }

            // 西側出口，面向外圍防線
            if (
                x < transverseMinX &&
                x >= transverseMinX - rampLength
            ) {
                const t = clamp((transverseMinX - x) / rampLength, 0, 1);
                return {
                    kind: 'portal',
                    t: t,
                    floorY: lerp(floorY, 0.0, t)
                };
            }
        }

        // 4. 南北向主幹隧道端部入口
        if (
            z < spineMinZ &&
            z >= spineMinZ - rampLength &&
            Math.abs(x - spineX) <= wallOut + 1.0
        ) {
            const t = clamp((spineMinZ - z) / rampLength, 0, 1);
            return {
                kind: 'portal',
                t: t,
                floorY: lerp(floorY, 0.0, t)
            };
        }

        if (
            z > spineMaxZ &&
            z <= spineMaxZ + rampLength &&
            Math.abs(x - spineX) <= wallOut + 1.0
        ) {
            const t = clamp((z - spineMaxZ) / rampLength, 0, 1);
            return {
                kind: 'portal',
                t: t,
                floorY: lerp(floorY, 0.0, t)
            };
        }

        // 5. 隧道上方覆土保護帶
        for (let i = 0; i < transverseZ.length; i += 1) {
            const tunnelZ = transverseZ[i];
            if (
                x >= transverseMinX - 4.0 &&
                x <= transverseMaxX + 4.0 &&
                Math.abs(z - tunnelZ) <= wallOut + 6.0
            ) {
                return {
                    kind: 'overpass',
                    minSurfaceY: 2.6
                };
            }
        }

        if (
            z >= spineMinZ - 4.0 &&
            z <= spineMaxZ + 4.0 &&
            Math.abs(x - spineX) <= wallOut + 6.0
        ) {
            return {
                kind: 'overpass',
                minSurfaceY: 2.6
            };
        }

        return null;
    }

    /**
     * 與 10 號模組 WestHillHeightmap._computeRawElevation 對齊的西側地形高度。
     * 10 號模組仍負責實際丘陵網格；此函式供初始化前及外部查詢使用。
     */
    function computeWarzone2000SurfaceHeight(x, z) {
        if (
            x < TERRAIN_CONFIG.westHillMinX ||
            x > TERRAIN_CONFIG.westHillMaxX
        ) {
            return 0.0;
        }

        // 與 10 號港區平坦碼頭分布規則一致
        const gridZ = Math.floor((z + TERRAIN_CONFIG.worldHalfSize) / 100.0);
        const isPortWharfBlock = (gridZ % 2 === 0) && x > -880.0;
        if (isPortWharfBlock) {
            return 0.0;
        }

        // 丘陵高度由確定性函式生成，確保每次重建座標相同
        const edgeBlend =
            smoothstep(-710.0, -760.0, x) *
            (1.0 - smoothstep(-955.0, -990.0, x));

        const ridge1 =
            Math.sin(x * 0.018 + 0.4) *
            Math.cos(z * 0.012) *
            3.8;

        const ridge2 =
            Math.cos(x * 0.008 + z * 0.009) *
            3.2;

        let height = (4.2 + ridge1 + ridge2) * edgeBlend;
        height = Math.max(0.0, height);

        const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
        if (tunnelInfo) {
            if (tunnelInfo.kind === 'portal') {
                return tunnelInfo.floorY;
            }
            if (tunnelInfo.kind === 'overpass') {
                height = Math.max(height, tunnelInfo.minSurfaceY);
            }
        }

        return clamp(height, 0.0, 12.0);
    }

    // ------------------------------------------------------------------------
    // 3. 既有地圖與靶場輔助函數（完整保留）
    // ------------------------------------------------------------------------
    function computeStreetGroundHeight(x, z) {
        const streetMask = 1 - smoothstep(6.5, 13.5, Math.abs(x));
        const radialDist = Math.sqrt(x * x + z * z);
        const outerBlend = smoothstep(
            20.0,
            TERRAIN_CONFIG.legacyPlayHalfSize + 14.0,
            radialDist
        );

        const wave =
            Math.sin(x * 0.14 + 0.5) *
            Math.cos(z * 0.11 - 0.3) *
            0.55;

        const microRubble = Math.sin((x - z) * 0.28) * 0.18;
        return (wave * outerBlend + microRubble * (1 - streetMask * 0.85)) * 1.4;
    }

    function createEpoxyFloorTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;

        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;

        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#171a1e';
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 42; i += 1) {
            const gx = (i * 97 + 23) % size;
            const gy = (i * 131 + 47) % size;
            const radius = 28 + (i % 5) * 18;
            const gradient = ctx.createRadialGradient(gx, gy, 2, gx, gy, radius);

            gradient.addColorStop(
                0,
                i % 2 === 0
                    ? 'rgba(68, 76, 86, 0.11)'
                    : 'rgba(10, 12, 15, 0.14)'
            );
            gradient.addColorStop(1, 'rgba(23, 26, 30, 0)');

            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.arc(gx, gy, radius, 0, Math.PI * 2);
            ctx.fill();
        }

        for (let s = 0; s < 900; s += 1) {
            const sx = (s * 73) % size;
            const sy = (s * 149) % size;
            const length = 4 + (s % 16);
            const angle = ((s * 37) % 180) * (Math.PI / 180);

            ctx.strokeStyle = s % 4 === 0
                ? 'rgba(165, 175, 188, 0.08)'
                : 'rgba(8, 10, 12, 0.22)';
            ctx.lineWidth = s % 7 === 0 ? 1.2 : 0.7;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(
                sx + Math.cos(angle) * length,
                sy + Math.sin(angle) * length
            );
            ctx.stroke();
        }

        const texture = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            texture.colorSpace = THREE.SRGBColorSpace;
        }
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(6, 14);
        disposables.push(texture);
        return texture;
    }

    function createRuinedAsphaltTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;

        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;

        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#2b2e33';
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 2400; i += 1) {
            const x = (i * 67) % size;
            const y = (i * 113) % size;
            ctx.fillStyle = i % 3 === 0
                ? 'rgba(120,126,134,0.14)'
                : 'rgba(14,16,19,0.25)';
            ctx.fillRect(x, y, 2, 2);
        }

        ctx.strokeStyle = 'rgba(12, 14, 16, 0.65)';
        ctx.lineWidth = 2;

        for (let c = 0; c < 18; c += 1) {
            let cx = (c * 59 + 17) % size;
            let cy = (c * 83 + 29) % size;

            ctx.beginPath();
            ctx.moveTo(cx, cy);

            for (let k = 0; k < 6; k += 1) {
                cx += (((c + k) * 23) % 28) - 14;
                cy += (((c * 2 + k) * 31) % 26) - 10;
                ctx.lineTo(cx, cy);
            }
            ctx.stroke();
        }

        const texture = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            texture.colorSpace = THREE.SRGBColorSpace;
        }
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(16, 16);
        disposables.push(texture);
        return texture;
    }

    // ------------------------------------------------------------------------
    // 4. MapTerrainGround 主類別
    // ------------------------------------------------------------------------
    class MapTerrainGround {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.textureFactory = null;
            this.currentMapId = 'warzone_industrial_2000';

            this.rootGroup = null;
            this.groundMesh = null;
            this.groundGeometry = null;
            this.platformMeshes = [];
            this.perimeterMeshes = [];
            this.registeredColliderIds = [];

            // 2000x2000 高度圖陣列與地下隧道查詢資料
            this.heightmap = null;
            this.tunnelSegments = [];
            this.spawnPoints = [];

            this._disposables = [];
            this._unsubscribers = [];
        }

        _resolveMapId(optsMapId) {
            if (optsMapId && typeof optsMapId === 'string') {
                return optsMapId;
            }

            if (GameState && typeof GameState.get === 'function') {
                const isRange = Boolean(GameState.get('match.isFiringRange', false));
                const stateMap = GameState.get('world.mapId', null);

                if (isRange || stateMap === 'firing_range') {
                    return 'firing_range';
                }
                if (stateMap === 'warzone_ruined_street_legacy') {
                    return 'warzone_ruined_street_legacy';
                }
                if (stateMap && typeof stateMap === 'string') {
                    return stateMap;
                }
            }

            return 'warzone_industrial_2000';
        }

        _resolvePbrFactory(explicitFactory) {
            return explicitFactory
                || this.textureFactory
                || TacticalWarfare.PBRTextureFactory
                || TacticalWarfare.PbrMaterials
                || null;
        }

        _getPbrMaterial(presetName, customOpts, fallbackHex, fallbackRough, fallbackMetal) {
            const factory = this._resolvePbrFactory();

            if (factory && typeof factory.getMaterial === 'function') {
                if (customOpts) {
                    return factory.getMaterial(
                        Object.assign({ preset: presetName }, customOpts)
                    );
                }
                return factory.getMaterial(presetName);
            }

            const THREE = global.THREE;
            const material = new THREE.MeshStandardMaterial({
                color: fallbackHex || 0x555b63,
                roughness: typeof fallbackRough === 'number' ? fallbackRough : 0.85,
                metalness: typeof fallbackMetal === 'number' ? fallbackMetal : 0.1
            });

            this._disposables.push(material);
            return material;
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('09_map_terrain_ground.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.scene = opts.scene
                || (TacticalWarfare.RendererCore &&
                    TacticalWarfare.RendererCore.getScene())
                || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.textureFactory = this._resolvePbrFactory(
                opts.pbrFactory || opts.textureFactory
            );
            this.currentMapId = this._resolveMapId(opts.mapId);

            if (!this.scene) {
                throw new Error('09_map_terrain_ground.js 找不到有效的 Three.js Scene');
            }

            this.setMap(this.currentMapId, opts);

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        setMap(mapId, opts) {
            const THREE = global.THREE;
            const nextId = this._resolveMapId(mapId);
            if (!this.scene) return this;

            if (opts && (opts.pbrFactory || opts.textureFactory)) {
                this.textureFactory = this._resolvePbrFactory(
                    opts.pbrFactory || opts.textureFactory
                );
            }

            this.currentMapId = nextId;
            this.clear();

            this.rootGroup = new THREE.Group();

            if (this.currentMapId === 'firing_range') {
                this.rootGroup.name = 'RangeEpoxyGroundGroup';
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this.rootGroup.name = 'WarzoneRuinedStreetLegacyGroup';
            } else {
                this.rootGroup.name = 'Warzone2000TerrainBaseGroup';
            }

            this.scene.add(this.rootGroup);

            if (this.currentMapId === 'firing_range') {
                this._buildRangeEpoxyFloor();
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this._buildLegacyStreetGround();
            } else {
                this._buildWarzone2000Terrain();
            }

            this._registerWithPhysics();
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

                        if (
                            payload.path === 'world.mapId' ||
                            payload.path === 'match.isFiringRange'
                        ) {
                            const nextId = this._resolveMapId(null);
                            if (nextId !== this.currentMapId) {
                                this.setMap(nextId);
                            }
                        }
                    })
                );
            }
        }

        // ====================================================================
        // A. 2000x2000 戰場基底與高度圖查詢
        // ====================================================================
        _generateHeightmapArray() {
            const cols = TERRAIN_CONFIG.heightmapCols;
            const rows = TERRAIN_CONFIG.heightmapRows;
            const cell = TERRAIN_CONFIG.heightmapCellSize;
            const half = TERRAIN_CONFIG.worldHalfSize;
            const data = new Float32Array(cols * rows);

            for (let row = 0; row < rows; row += 1) {
                const worldZ = -half + row * cell;
                const rowOffset = row * cols;

                for (let col = 0; col < cols; col += 1) {
                    const worldX = -half + col * cell;
                    data[rowOffset + col] =
                        computeWarzone2000SurfaceHeight(worldX, worldZ);
                }
            }

            this.heightmap = data;
            return data;
        }

        _sampleHeightmapBilinear(x, z) {
            if (!this.heightmap) {
                return computeWarzone2000SurfaceHeight(x, z);
            }

            const half = TERRAIN_CONFIG.worldHalfSize;
            const cell = TERRAIN_CONFIG.heightmapCellSize;
            const cols = TERRAIN_CONFIG.heightmapCols;
            const rows = TERRAIN_CONFIG.heightmapRows;

            const fx = clamp((x + half) / cell, 0, cols - 1.0001);
            const fz = clamp((z + half) / cell, 0, rows - 1.0001);

            const c0 = Math.floor(fx);
            const r0 = Math.floor(fz);
            const c1 = Math.min(cols - 1, c0 + 1);
            const r1 = Math.min(rows - 1, r0 + 1);

            const tx = fx - c0;
            const tz = fz - r0;

            const h00 = this.heightmap[r0 * cols + c0];
            const h10 = this.heightmap[r0 * cols + c1];
            const h01 = this.heightmap[r1 * cols + c0];
            const h11 = this.heightmap[r1 * cols + c1];

            const h0 = lerp(h00, h10, tx);
            const h1 = lerp(h01, h11, tx);
            return lerp(h0, h1, tz);
        }

        /**
         * 建立 2000x2000 底層地面。
         * 道路、廣場、街區、港區、丘陵及隧道由 10 號建築模組負責，
         * 避免 09 與 10 重複建模而產生重疊面、錯位道路或雙份隧道碰撞。
         */
        _buildWarzone2000Terrain() {
            const THREE = global.THREE;

            this._generateHeightmapArray();
            this.tunnelSegments = [];
            this.spawnPoints = [];

            const size = TERRAIN_CONFIG.worldSize;
            const geometry = new THREE.PlaneGeometry(size, size, 1, 1);
            geometry.rotateX(-Math.PI * 0.5);
            this._disposables.push(geometry);

            const material = this._getPbrMaterial(
                'floor_concrete',
                {
                    cacheKey: 'warzone2000_terrain_base',
                    repeatX: 40,
                    repeatY: 40
                },
                0x444b53,
                0.92,
                0.04
            );

            const ground = new THREE.Mesh(geometry, material);
            ground.name = 'Warzone2000TerrainBase';
            ground.position.set(0, -0.12, 0);
            ground.receiveShadow = true;
            ground.castShadow = false;

            this.groundGeometry = geometry;
            this.groundMesh = ground;
            this.rootGroup.add(ground);

            this._populateTerrainSpawnAnchors();
        }

        /**
         * 公開 Heightmap 高度查詢優先讀取 10 號模組丘陵高度，
         * 以確保顯示地形與玩家實際地表高度一致。
         */
        _getAlignedBuildingHeight(x, z) {
            const buildings = TacticalWarfare.MapBuildings;
            if (!buildings || !buildings.westHeightmap) {
                return null;
            }

            const heightmap = buildings.westHeightmap;
            if (
                x < heightmap.minX ||
                x > heightmap.maxX ||
                z < heightmap.minZ ||
                z > heightmap.maxZ ||
                typeof heightmap.sampleHeight !== 'function'
            ) {
                return null;
            }

            const height = heightmap.sampleHeight(x, z);
            return typeof height === 'number' && Number.isFinite(height)
                ? height
                : null;
        }

        _populateTerrainSpawnAnchors() {
            const points = [];

            // 中央貨櫃樞紐通道與主要十字路口
            const hubCoords = [
                [0, -450], [0, -150], [0, 150], [0, 450],
                [-145, -300], [-145, 0], [-145, 300],
                [145, -300], [145, 0], [145, 300],
                [-75, -600], [75, -600], [-75, 600], [75, 600]
            ];

            for (let i = 0; i < hubCoords.length; i += 1) {
                points.push({
                    x: hubCoords[i][0],
                    y: 0.0,
                    z: hubCoords[i][1],
                    sector: 'central_container_hub'
                });
            }

            // 東側街區道路與建築群外圍
            const eastX = [420, 620, 820];
            const eastZ = [-600, -300, 0, 300, 600];

            for (let ix = 0; ix < eastX.length; ix += 1) {
                for (let iz = 0; iz < eastZ.length; iz += 1) {
                    points.push({
                        x: eastX[ix],
                        y: 0.0,
                        z: eastZ[iz],
                        sector: 'east_stepped_buildings'
                    });
                }
            }

            // 西側港區、丘陵邊緣及外圍防線
            const westSurfaceCoords = [
                [-720, -650], [-720, 650],
                [-780, -300], [-780, 300],
                [-900, -700], [-900, -250], [-900, 250], [-900, 700],
                [-960, -500], [-960, 500]
            ];

            for (let i = 0; i < westSurfaceCoords.length; i += 1) {
                const x = westSurfaceCoords[i][0];
                const z = westSurfaceCoords[i][1];

                points.push({
                    x: x,
                    y: computeWarzone2000SurfaceHeight(x, z),
                    z: z,
                    sector: 'west_hills_bunkers'
                });
            }

            // 地下隧道候選點位，與 10 號模組隧道軸線一致
            const tunnelCoords = [
                [-850, -450], [-850, 0], [-850, 450],
                [-930, -450], [-770, -450],
                [-930, 0], [-770, 0],
                [-930, 450], [-770, 450],
                [-850, -320], [-850, 320]
            ];

            for (let i = 0; i < tunnelCoords.length; i += 1) {
                points.push({
                    x: tunnelCoords[i][0],
                    y: TERRAIN_CONFIG.tunnelFloorY,
                    z: tunnelCoords[i][1],
                    sector: 'west_underground_tunnel'
                });
            }

            this.spawnPoints = points;
        }

        // ====================================================================
        // B. 保留：既有室內靶場與舊版微型街道生成邏輯
        // ====================================================================
        _buildRangeEpoxyFloor() {
            const THREE = global.THREE;
            const epoxyTexture = createEpoxyFloorTexture(THREE, this._disposables);

            const width = TERRAIN_CONFIG.rangeHalfWidth * 2;
            const length = TERRAIN_CONFIG.rangeFrontZ - TERRAIN_CONFIG.rangeBackZ;
            const centerZ =
                (TERRAIN_CONFIG.rangeFrontZ + TERRAIN_CONFIG.rangeBackZ) * 0.5;

            const geometry = new THREE.PlaneGeometry(width, length);
            geometry.rotateX(-Math.PI * 0.5);
            this._disposables.push(geometry);

            const material = new THREE.MeshStandardMaterial({
                color: 0x1c2026,
                map: epoxyTexture,
                roughness: 0.34,
                metalness: 0.42
            });
            this._disposables.push(material);

            const ground = new THREE.Mesh(geometry, material);
            ground.name = 'IndoorRangeEpoxyFloor';
            ground.position.set(0, 0, centerZ);
            ground.receiveShadow = true;

            this.groundGeometry = geometry;
            this.groundMesh = ground;
            this.rootGroup.add(ground);

            // 靶道距離標線（10m / 20m / 30m / 40m）
            const stripeMaterial = new THREE.MeshStandardMaterial({
                color: 0x383e46,
                roughness: 0.5,
                metalness: 0.3
            });
            this._disposables.push(stripeMaterial);

            const markerZList = [-5.0, -15.0, -25.0, -35.0];
            for (let i = 0; i < markerZList.length; i += 1) {
                const stripeGeometry = new THREE.PlaneGeometry(width - 0.8, 0.08);
                stripeGeometry.rotateX(-Math.PI * 0.5);
                this._disposables.push(stripeGeometry);

                const stripe = new THREE.Mesh(stripeGeometry, stripeMaterial);
                stripe.position.set(0, 0.004, markerZList[i]);
                stripe.receiveShadow = true;
                this.rootGroup.add(stripe);
            }
        }

        _buildLegacyStreetGround() {
            const THREE = global.THREE;
            const size = TERRAIN_CONFIG.legacyGroundHalfSize * 2;
            const segments = TERRAIN_CONFIG.legacyGridSegments;

            const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
            geometry.rotateX(-Math.PI * 0.5);

            const position = geometry.attributes.position;
            const vertexCount = position.count;
            const colors = new Float32Array(vertexCount * 3);

            const roadColor = new THREE.Color(0x9ea4ad);
            const rubbleColor = new THREE.Color(0x7c8187);
            const tempColor = new THREE.Color();

            for (let i = 0; i < vertexCount; i += 1) {
                const x = position.getX(i);
                const z = position.getZ(i);
                const y = computeStreetGroundHeight(x, z);

                position.setY(i, y);

                const roadFactor = smoothstep(5.5, 13.0, Math.abs(x));
                tempColor.copy(roadColor).lerp(rubbleColor, roadFactor);

                colors[i * 3] = tempColor.r;
                colors[i * 3 + 1] = tempColor.g;
                colors[i * 3 + 2] = tempColor.b;
            }

            geometry.setAttribute(
                'color',
                new THREE.BufferAttribute(colors, 3)
            );
            geometry.computeVertexNormals();
            this._disposables.push(geometry);

            const asphaltTexture = createRuinedAsphaltTexture(
                THREE,
                this._disposables
            );

            const material = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: asphaltTexture,
                vertexColors: true,
                roughness: 0.86,
                metalness: 0.12
            });
            this._disposables.push(material);

            const ground = new THREE.Mesh(geometry, material);
            ground.name = 'WarzoneRuinedStreetGround';
            ground.receiveShadow = true;

            this.groundGeometry = geometry;
            this.groundMesh = ground;
            this.rootGroup.add(ground);

            const dashMaterial = new THREE.MeshStandardMaterial({
                color: 0x8e8664,
                roughness: 0.85,
                metalness: 0.05
            });
            this._disposables.push(dashMaterial);

            const dashGeometry = new THREE.PlaneGeometry(0.18, 2.4);
            dashGeometry.rotateX(-Math.PI * 0.5);
            this._disposables.push(dashGeometry);

            for (let z = 14; z >= -28; z -= 6) {
                if (z === -2) continue;

                const dash = new THREE.Mesh(dashGeometry, dashMaterial);
                dash.position.set(
                    0,
                    computeStreetGroundHeight(0, z) + 0.015,
                    z
                );
                dash.receiveShadow = true;
                this.rootGroup.add(dash);
            }
        }

        // ====================================================================
        // C. 物理碰撞箱註冊（AABB）
        // ====================================================================
        _registerWithPhysics() {
            if (!this.physics || typeof this.physics.addBoxCollider !== 'function') {
                return;
            }

            if (typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i += 1) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];

            if (this.currentMapId === 'firing_range') {
                const halfWidth = TERRAIN_CONFIG.rangeHalfWidth;
                const frontZ = TERRAIN_CONFIG.rangeFrontZ;
                const backZ = TERRAIN_CONFIG.rangeBackZ;

                const bounds = [
                    {
                        id: 'range_bound_n',
                        minX: -halfWidth,
                        maxX: halfWidth,
                        minY: -1,
                        maxY: 6,
                        minZ: backZ - 1,
                        maxZ: backZ
                    },
                    {
                        id: 'range_bound_s',
                        minX: -halfWidth,
                        maxX: halfWidth,
                        minY: -1,
                        maxY: 6,
                        minZ: frontZ,
                        maxZ: frontZ + 1
                    },
                    {
                        id: 'range_bound_w',
                        minX: -halfWidth - 1,
                        maxX: -halfWidth,
                        minY: -1,
                        maxY: 6,
                        minZ: backZ,
                        maxZ: frontZ
                    },
                    {
                        id: 'range_bound_e',
                        minX: halfWidth,
                        maxX: halfWidth + 1,
                        minY: -1,
                        maxY: 6,
                        minZ: backZ,
                        maxZ: frontZ
                    }
                ];

                for (let i = 0; i < bounds.length; i += 1) {
                    const bound = bounds[i];

                    this.physics.addBoxCollider({
                        id: bound.id,
                        minX: bound.minX,
                        maxX: bound.maxX,
                        minY: bound.minY,
                        maxY: bound.maxY,
                        minZ: bound.minZ,
                        maxZ: bound.maxZ,
                        surfaceType: 'concrete',
                        blocksMovement: true,
                        blocksBullets: false,
                        isDynamic: false
                    });

                    this.registeredColliderIds.push(bound.id);
                }
                return;
            }

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                const half = 26.0;
                const height = 6.0;
                const thickness = 1.2;

                const wallBoxes = [
                    {
                        id: 'street_bound_n',
                        minX: -half,
                        maxX: half,
                        minY: -1,
                        maxY: height,
                        minZ: -34 - thickness,
                        maxZ: -34
                    },
                    {
                        id: 'street_bound_s',
                        minX: -half,
                        maxX: half,
                        minY: -1,
                        maxY: height,
                        minZ: 24,
                        maxZ: 24 + thickness
                    },
                    {
                        id: 'street_bound_w',
                        minX: -half - thickness,
                        maxX: -half,
                        minY: -1,
                        maxY: height,
                        minZ: -34,
                        maxZ: 24
                    },
                    {
                        id: 'street_bound_e',
                        minX: half,
                        maxX: half + thickness,
                        minY: -1,
                        maxY: height,
                        minZ: -34,
                        maxZ: 24
                    }
                ];

                for (let i = 0; i < wallBoxes.length; i += 1) {
                    const wall = wallBoxes[i];

                    this.physics.addBoxCollider({
                        id: wall.id,
                        minX: wall.minX,
                        maxX: wall.maxX,
                        minY: wall.minY,
                        maxY: wall.maxY,
                        minZ: wall.minZ,
                        maxZ: wall.maxZ,
                        surfaceType: 'concrete',
                        blocksMovement: true,
                        blocksBullets: false,
                        isDynamic: false
                    });

                    this.registeredColliderIds.push(wall.id);
                }
                return;
            }

            // 2000x2000 戰場四向空氣邊界牆（±1000m）
            const half = TERRAIN_CONFIG.worldHalfSize;
            const height = 80.0;
            const thickness = 4.0;

            const perimeterBoxes = [
                {
                    id: 'wz2000_bound_n',
                    minX: -half,
                    maxX: half,
                    minY: -20,
                    maxY: height,
                    minZ: -half - thickness,
                    maxZ: -half
                },
                {
                    id: 'wz2000_bound_s',
                    minX: -half,
                    maxX: half,
                    minY: -20,
                    maxY: height,
                    minZ: half,
                    maxZ: half + thickness
                },
                {
                    id: 'wz2000_bound_w',
                    minX: -half - thickness,
                    maxX: -half,
                    minY: -20,
                    maxY: height,
                    minZ: -half,
                    maxZ: half
                },
                {
                    id: 'wz2000_bound_e',
                    minX: half,
                    maxX: half + thickness,
                    minY: -20,
                    maxY: height,
                    minZ: -half,
                    maxZ: half
                }
            ];

            for (let i = 0; i < perimeterBoxes.length; i += 1) {
                const bound = perimeterBoxes[i];

                this.physics.addBoxCollider({
                    id: bound.id,
                    minX: bound.minX,
                    maxX: bound.maxX,
                    minY: bound.minY,
                    maxY: bound.maxY,
                    minZ: bound.minZ,
                    maxZ: bound.maxZ,
                    surfaceType: 'concrete',
                    blocksMovement: true,
                    blocksBullets: false,
                    isDynamic: false
                });

                this.registeredColliderIds.push(bound.id);
            }

            // 大地圖地下隧道 AABB 由 10 號建築模組註冊。
            // 09 不重複註冊隧道碰撞，以免玩家被兩套不一致碰撞盒卡住。
        }

        // ====================================================================
        // D. 公開空間查詢與隨機刷怪點位介面
        // ====================================================================
        getHeightAt(x, z) {
            if (this.currentMapId === 'firing_range') {
                return 0.0;
            }

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return computeStreetGroundHeight(x, z);
            }

            const buildingHeight = this._getAlignedBuildingHeight(x, z);
            if (buildingHeight !== null) {
                return buildingHeight;
            }

            return this._sampleHeightmapBilinear(x, z);
        }

        /**
         * 立體表面高度查詢：
         * - firing_range 與舊街道保留原本單層地面邏輯
         * - 新戰場採用 10 號模組高度圖作為西側實際丘陵高度
         * - 隧道／入口只在對應的通道範圍內回傳地下高度
         */
        getSurfaceHeightAt(x, currentY, z) {
            if (this.currentMapId === 'firing_range') {
                return 0.0;
            }

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return computeStreetGroundHeight(x, z);
            }

            const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
            if (tunnelInfo) {
                if (tunnelInfo.kind === 'portal') {
                    return tunnelInfo.floorY;
                }

                if (
                    tunnelInfo.kind === 'shaft' &&
                    typeof currentY === 'number' &&
                    currentY < -0.8
                ) {
                    return tunnelInfo.floorY;
                }

                if (tunnelInfo.kind === 'overpass') {
                    return Math.max(
                        this.getHeightAt(x, z),
                        tunnelInfo.minSurfaceY
                    );
                }
            }

            return this.getHeightAt(x, z);
        }

        isInsideTunnel(x, y, z) {
            if (
                this.currentMapId === 'firing_range' ||
                this.currentMapId === 'warzone_ruined_street_legacy'
            ) {
                return false;
            }

            const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
            if (!tunnelInfo || tunnelInfo.kind !== 'shaft') {
                return false;
            }

            const floorY = TERRAIN_CONFIG.tunnelFloorY;
            const ceilingY = TERRAIN_CONFIG.tunnelCeilingY;

            return (
                typeof y === 'number' &&
                y >= floorY - 0.5 &&
                y <= ceilingY + 0.8
            );
        }

        getSurfaceTypeAt(x, z) {
            if (this.currentMapId === 'firing_range') {
                return 'concrete';
            }

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return Math.abs(x) <= 7.5 ? 'concrete' : 'dirt';
            }

            const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
            if (
                tunnelInfo &&
                (tunnelInfo.kind === 'shaft' || tunnelInfo.kind === 'portal')
            ) {
                return 'concrete';
            }

            if (x < TERRAIN_CONFIG.westHillMaxX) {
                return 'dirt';
            }

            return 'concrete';
        }

        getPlayBounds() {
            if (this.currentMapId === 'firing_range') {
                return {
                    minX: -TERRAIN_CONFIG.rangeHalfWidth,
                    maxX: TERRAIN_CONFIG.rangeHalfWidth,
                    minZ: TERRAIN_CONFIG.rangeBackZ,
                    maxZ: TERRAIN_CONFIG.rangeFrontZ
                };
            }

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return {
                    minX: -24.0,
                    maxX: 24.0,
                    minZ: -32.0,
                    maxZ: 22.0
                };
            }

            const limit = TERRAIN_CONFIG.worldHalfSize - 4.0;
            return {
                minX: -limit,
                maxX: limit,
                minZ: -limit,
                maxZ: limit
            };
        }

        getHeightmapData() {
            if (!this.heightmap) return null;

            return {
                grid: this.heightmap,
                cols: TERRAIN_CONFIG.heightmapCols,
                rows: TERRAIN_CONFIG.heightmapRows,
                cellSize: TERRAIN_CONFIG.heightmapCellSize,
                minX: -TERRAIN_CONFIG.worldHalfSize,
                maxX: TERRAIN_CONFIG.worldHalfSize,
                minZ: -TERRAIN_CONFIG.worldHalfSize,
                maxZ: TERRAIN_CONFIG.worldHalfSize
            };
        }

        getSpawnPoints() {
            return this.spawnPoints.slice();
        }

        getRandomSpawnPoints(count, playerPos) {
            const pool = this.spawnPoints.slice();

            for (let i = pool.length - 1; i > 0; i -= 1) {
                const j = Math.floor(Math.random() * (i + 1));
                const temp = pool[i];
                pool[i] = pool[j];
                pool[j] = temp;
            }

            if (!playerPos || typeof playerPos.x !== 'number') {
                return pool.slice(0, count || pool.length);
            }

            const filtered = pool.filter((point) => {
                return Math.hypot(
                    point.x - playerPos.x,
                    point.z - playerPos.z
                ) >= 35.0;
            });

            return filtered.slice(0, count || filtered.length);
        }

        clear() {
            if (this.physics && typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i += 1) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];

            for (let i = 0; i < this._disposables.length; i += 1) {
                const disposable = this._disposables[i];
                if (disposable && typeof disposable.dispose === 'function') {
                    disposable.dispose();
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
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i += 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }

            this._unsubscribers = [];
            this.clear();
            this.heightmap = null;
            this.initialized = false;
        }
    }

    // ------------------------------------------------------------------------
    // 5. 建立單例並註冊至全域命名空間
    // ------------------------------------------------------------------------
    const mapTerrainGroundInstance = new MapTerrainGround();

    const moduleExport = {
        MapTerrainGroundClass: MapTerrainGround,
        instance: mapTerrainGroundInstance,
        TERRAIN_CONFIG: TERRAIN_CONFIG,
        WEST_TUNNEL_LAYOUT: WEST_TUNNEL_LAYOUT,
        computeWarzone2000SurfaceHeight: computeWarzone2000SurfaceHeight,
        computeStreetGroundHeight: computeStreetGroundHeight,
        evaluateTunnelPortalAndShaft: evaluateTunnelPortalAndShaft
    };

    TacticalWarfare.MapTerrainGround = mapTerrainGroundInstance;
    TacticalWarfare.registerModule('09_map_terrain_ground', moduleExport);
})(window);

/**
 * ============================================================================
 * 09_map_terrain_ground.js
 * 2000x2000 程式化幾何陣列戰場地形、高度圖丘陵、地下混凝土隧道與靶場保留系統
 * ============================================================================
 * 職責：
 * 1. 完整保留既有室內靶場（firing_range）環氧樹脂地坪與邊界碰撞
 * 2. 建立 2000x2000 固定座標系戰區大地圖三大區域基底：
 *    - 中央（X: -260 ~ +260）：貫穿南北的貨櫃物流樞紐瀝青廣場與十字交火道路網
 *    - 東側（X: +260 ~ +1000）：二維網格建築群平坦混凝土／柏油街區基底
 *    - 西側（X: -1000 ~ -260）：Float32Array 高度圖（Heightmap）起伏丘陵＋對稱地下混凝土隧道
 * 3. 註冊地圖外圍與地下隧道 AABB 碰撞體積，並提供 O(1) 地表／地下高度查詢與隨機刷怪點採樣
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

        // 三大核心幾何區塊 X 軸分界
        westHillMaxX: -260.0,     // 西側高度圖丘陵與地下掩體區：[-1000, -260]
        centralHubHalfX: 260.0,   // 中央貨櫃物流樞紐區：[-260, +260]
        eastUrbanMinX: 260.0,     // 東側階梯式建築群區：[+260, +1000]

        // 西側地下混凝土隧道幾何規格
        tunnelFloorY: -4.8,
        tunnelClearHeight: 4.2,
        tunnelInnerHalfWidth: 4.2,
        tunnelWallThickness: 1.2,
        tunnelRoofThickness: 1.0,
        tunnelRampLength: 36.0,

        // 保留：既有室內靶場參數（firing_range）
        rangeHalfWidth: 11.2,
        rangeFrontZ: 17.5,
        rangeBackZ: -43.5,

        // 保留：舊版微型街道參數（僅當明確指定 warzone_ruined_street_legacy 時啟用）
        legacyPlayHalfSize: 38.0,
        legacyGroundHalfSize: 120.0,
        legacyGridSegments: 72
    });

    // 西側地下掩體通道網（3 條東西向橫貫隧道 + 1 條南北向主幹隧道，結構完全對稱）
    const WEST_TUNNEL_LAYOUT = Object.freeze({
        transverseZ: [-320.0, 0.0, 320.0],
        transverseMinX: -760.0,
        transverseMaxX: -340.0,
        spineX: -550.0,
        spineMinZ: -480.0,
        spineMaxZ: 480.0
    });

    function clamp(val, minVal, maxVal) {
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
    // 2. 地下隧道與入口壕溝幾何查詢器（供高度圖雕刻與立體行走判定共用）
    // ------------------------------------------------------------------------
    function evaluateTunnelPortalAndShaft(x, z) {
        const hw = TERRAIN_CONFIG.tunnelInnerHalfWidth;
        const wallOut = hw + TERRAIN_CONFIG.tunnelWallThickness;
        const rampLen = TERRAIN_CONFIG.tunnelRampLength;
        const floorY = TERRAIN_CONFIG.tunnelFloorY;

        const tList = WEST_TUNNEL_LAYOUT.transverseZ;
        const tMinX = WEST_TUNNEL_LAYOUT.transverseMinX;
        const tMaxX = WEST_TUNNEL_LAYOUT.transverseMaxX;
        const sX = WEST_TUNNEL_LAYOUT.spineX;
        const sMinZ = WEST_TUNNEL_LAYOUT.spineMinZ;
        const sMaxZ = WEST_TUNNEL_LAYOUT.spineMaxZ;

        // 1. 檢查是否在封閉隧道主體內部（東西向橫貫隧道）
        for (let i = 0; i < tList.length; i = i + 1) {
            const tz = tList[i];
            if (Math.abs(z - tz) <= hw && x >= tMinX && x <= tMaxX) {
                return { kind: 'shaft', floorY: floorY };
            }
        }
        // 檢查是否在封閉隧道主體內部（南北向主幹隧道）
        if (Math.abs(x - sX) <= hw && z >= sMinZ && z <= sMaxZ) {
            return { kind: 'shaft', floorY: floorY };
        }

        // 2. 檢查是否在 8 座地表入口斜坡壕溝內（t = 0 為隧道口 -4.8m，t = 1 為地表入口 0m）
        for (let i = 0; i < tList.length; i = i + 1) {
            const tz = tList[i];
            // 東側入口（面朝中央貨櫃區）
            if (x > tMaxX && x <= tMaxX + rampLen && Math.abs(z - tz) <= wallOut + 1.5) {
                const t = clamp((x - tMaxX) / rampLen, 0, 1);
                return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
            }
            // 西側入口（面朝西側高地防線）
            if (x < tMinX && x >= tMinX - rampLen && Math.abs(z - tz) <= wallOut + 1.5) {
                const t = clamp((tMinX - x) / rampLen, 0, 1);
                return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
            }
        }

        // 北側主幹入口
        if (z < sMinZ && z >= sMinZ - rampLen && Math.abs(x - sX) <= wallOut + 1.5) {
            const t = clamp((sMinZ - z) / rampLen, 0, 1);
            return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
        }
        // 南側主幹入口
        if (z > sMaxZ && z <= sMaxZ + rampLen && Math.abs(x - sX) <= wallOut + 1.5) {
            const t = clamp((z - sMaxZ) / rampLen, 0, 1);
            return { kind: 'portal', t: t, floorY: lerp(floorY, 0.0, t) };
        }

        // 3. 檢查是否在隧道覆土保護帶（確保丘陵地表高於隧道頂板，不會穿模）
        for (let i = 0; i < tList.length; i = i + 1) {
            const tz = tList[i];
            if (x >= tMinX - 4 && x <= tMaxX + 4 && Math.abs(z - tz) <= wallOut + 6.0) {
                return { kind: 'overpass', minSurfaceY: 2.6 };
            }
        }
        if (z >= sMinZ - 4 && z <= sMaxZ + 4 && Math.abs(x - sX) <= wallOut + 6.0) {
            return { kind: 'overpass', minSurfaceY: 2.6 };
        }

        return null;
    }

    /**
     * 計算 2000x2000 戰區大地圖的連續地表高度函數（用於生成 Heightmap 陣列）
     */
    function computeWarzone2000SurfaceHeight(x, z) {
        // 中央物流樞紐（-260 ~ +260）與東側現代建築群（+260 ~ +1000）維持平坦工業地坪 y = 0
        if (x >= TERRAIN_CONFIG.westHillMaxX) {
            return 0.0;
        }

        // 西側丘陵緩衝過渡帶（-260 至 -300 平滑抬升）
        const edgeBlend = smoothstep(TERRAIN_CONFIG.westHillMaxX, TERRAIN_CONFIG.westHillMaxX - 42.0, x);
        // 地圖最西側邊緣（-950 至 -1000）形成天然防線高地
        const borderRidge = smoothstep(-910.0, -995.0, x) * 14.0;

        // 多頻確定性幾何丘陵波函數（營造硬表面戰術高地與山谷縱深）
        const ridge1 = (Math.sin(x * 0.011 + 0.4) * Math.cos(z * 0.009 - 0.2) + 1.0) * 5.2;
        const ridge2 = (Math.sin((x * 0.023 - z * 0.019) + 1.1) + 1.0) * 2.4;
        const terrace = Math.cos(z * 0.015) * Math.sin(x * 0.017) * 1.8;

        let rawHillY = (ridge1 + ridge2 + terrace + borderRidge) * edgeBlend;

        // 結合地下掩體通道覆土與地表入口壕溝雕刻
        const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
        if (tunnelInfo) {
            if (tunnelInfo.kind === 'portal') {
                // 入口斜坡壕溝：平順下切至隧道入口標高
                return tunnelInfo.floorY;
            }
            if (tunnelInfo.kind === 'overpass') {
                // 隧道上方維持至少 +2.6m 丘陵覆土，確保地下隧道完全隱藏於地表之下
                rawHillY = Math.max(rawHillY, tunnelInfo.minSurfaceY);
            }
        }

        return clamp(rawHillY, -6.0, 28.0);
    }

    // ------------------------------------------------------------------------
    // 3. 既有地圖與靶場輔助函數（完整保留）
    // ------------------------------------------------------------------------
    function computeStreetGroundHeight(x, z) {
        const streetMask = 1 - smoothstep(6.5, 13.5, Math.abs(x));
        const radialDist = Math.sqrt(x * x + z * z);
        const outerBlend = smoothstep(20.0, TERRAIN_CONFIG.legacyPlayHalfSize + 14, radialDist);

        const wave = Math.sin(x * 0.14 + 0.5) * Math.cos(z * 0.11 - 0.3) * 0.55;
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

        for (let i = 0; i < 42; i++) {
            const gx = ((i * 97 + 23) % size);
            const gy = ((i * 131 + 47) % size);
            const rad = 28 + (i % 5) * 18;
            const grad = ctx.createRadialGradient(gx, gy, 2, gx, gy, rad);
            grad.addColorStop(0, i % 2 === 0 ? 'rgba(68, 76, 86, 0.11)' : 'rgba(10, 12, 15, 0.14)');
            grad.addColorStop(1, 'rgba(23, 26, 30, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(gx, gy, rad, 0, Math.PI * 2);
            ctx.fill();
        }

        for (let s = 0; s < 900; s++) {
            const sx = (s * 73) % size;
            const sy = (s * 149) % size;
            const len = 4 + (s % 16);
            const angle = ((s * 37) % 180) * (Math.PI / 180);
            ctx.strokeStyle = s % 4 === 0 ? 'rgba(165, 175, 188, 0.08)' : 'rgba(8, 10, 12, 0.22)';
            ctx.lineWidth = s % 7 === 0 ? 1.2 : 0.7;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + Math.cos(angle) * len, sy + Math.sin(angle) * len);
            ctx.stroke();
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(6, 14);
        disposables.push(tex);
        return tex;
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

        for (let i = 0; i < 2400; i++) {
            const x = (i * 67) % size;
            const y = (i * 113) % size;
            ctx.fillStyle = i % 3 === 0 ? 'rgba(120,126,134,0.14)' : 'rgba(14,16,19,0.25)';
            ctx.fillRect(x, y, 2, 2);
        }

        ctx.strokeStyle = 'rgba(12, 14, 16, 0.65)';
        ctx.lineWidth = 2;
        for (let c = 0; c < 18; c++) {
            let cx = (c * 59 + 17) % size;
            let cy = (c * 83 + 29) % size;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            for (let k = 0; k < 6; k++) {
                cx += (((c + k) * 23) % 28) - 14;
                cy += (((c * 2 + k) * 31) % 26) - 10;
                ctx.lineTo(cx, cy);
            }
            ctx.stroke();
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(16, 16);
        disposables.push(tex);
        return tex;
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

            // 2000x2000 高度圖陣列與地下隧道註冊表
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
                    return factory.getMaterial(Object.assign({ preset: presetName }, customOpts));
                }
                return factory.getMaterial(presetName);
            }
            const THREE = global.THREE;
            const mat = new THREE.MeshStandardMaterial({
                color: fallbackHex || 0x555b63,
                roughness: typeof fallbackRough === 'number' ? fallbackRough : 0.85,
                metalness: typeof fallbackMetal === 'number' ? fallbackMetal : 0.1
            });
            this._disposables.push(mat);
            return mat;
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('09_map_terrain_ground.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.textureFactory = this._resolvePbrFactory(opts.pbrFactory || opts.textureFactory);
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
                this.textureFactory = this._resolvePbrFactory(opts.pbrFactory || opts.textureFactory);
            }

            this.currentMapId = nextId;
            this.clear();

            this.rootGroup = new THREE.Group();
            if (this.currentMapId === 'firing_range') {
                this.rootGroup.name = 'RangeEpoxyGroundGroup';
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this.rootGroup.name = 'WarzoneRuinedStreetLegacyGroup';
            } else {
                this.rootGroup.name = 'Warzone2000ProceduralTerrainGroup';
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

        // ====================================================================
        // A. 2000x2000 程式化幾何陣列戰場地形（Heightmap + 三分區基底 + 地下隧道）
        // ====================================================================
        _generateHeightmapArray() {
            const cols = TERRAIN_CONFIG.heightmapCols;
            const rows = TERRAIN_CONFIG.heightmapRows;
            const cell = TERRAIN_CONFIG.heightmapCellSize;
            const half = TERRAIN_CONFIG.worldHalfSize;
            const data = new Float32Array(cols * rows);

            for (let r = 0; r < rows; r = r + 1) {
                const wz = -half + r * cell;
                const rowOffset = r * cols;
                for (let c = 0; c < cols; c = c + 1) {
                    const wx = -half + c * cell;
                    data[rowOffset + c] = computeWarzone2000SurfaceHeight(wx, wz);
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

            const h0 = h00 + (h10 - h00) * tx;
            const h1 = h01 + (h11 - h01) * tx;
            return h0 + (h1 - h0) * tz;
        }

        _buildWarzone2000Terrain() {
            const THREE = global.THREE;
            this._generateHeightmapArray();
            this.tunnelSegments = [];
            this.spawnPoints = [];

            // 1. 西側高度圖丘陵網格（X: -1000 ~ -260, Z: -1000 ~ +1000）
            this._buildWestHeightmapHillMesh(THREE);

            // 2. 西側對稱地下混凝土隧道網與地表斜坡入口（8 座入口 + 4 條主軸隧道）
            this._buildWestUndergroundTunnels(THREE);

            // 3. 中央貨櫃物流樞紐瀝青廣場與南北／東西十字交火道路網（X: -260 ~ +260）
            this._buildCentralLogisticsGround(THREE);

            // 4. 東側現代階梯式建築群棋盤街區地基（X: +260 ~ +1000）
            this._buildEastUrbanGridGround(THREE);

            // 5. 註冊三大區塊基礎地表／地下出生點錨點
            this._populateTerrainSpawnAnchors();
        }

        _buildWestHeightmapHillMesh(THREE) {
            const westMinX = -TERRAIN_CONFIG.worldHalfSize; // -1000
            const westMaxX = TERRAIN_CONFIG.westHillMaxX;   // -260
            const width = westMaxX - westMinX;              // 740m
            const length = TERRAIN_CONFIG.worldSize;        // 2000m
            const centerX = (westMinX + westMaxX) * 0.5;    // -630

            const segX = Math.round(width / TERRAIN_CONFIG.heightmapCellSize);  // 92
            const segZ = Math.round(length / TERRAIN_CONFIG.heightmapCellSize); // 250

            const geo = new THREE.PlaneGeometry(width, length, segX, segZ);
            geo.rotateX(-Math.PI * 0.5);

            const posAttr = geo.attributes.position;
            const count = posAttr.count;
            const colors = new Float32Array(count * 3);

            const lowSoilColor = new THREE.Color(0x6e7368);
            const midGrassColor = new THREE.Color(0x88917d);
            const highRockColor = new THREE.Color(0x9da19b);
            const trenchColor = new THREE.Color(0x52575e);
            const tmpColor = new THREE.Color();

            for (let i = 0; i < count; i = i + 1) {
                const wx = posAttr.getX(i) + centerX;
                const wz = posAttr.getZ(i);
                const wy = this._sampleHeightmapBilinear(wx, wz);
                posAttr.setY(i, wy);

                if (wy < -0.2) {
                    tmpColor.copy(trenchColor);
                } else if (wy < 6.0) {
                    tmpColor.copy(lowSoilColor).lerp(midGrassColor, clamp(wy / 6.0, 0, 1));
                } else {
                    tmpColor.copy(midGrassColor).lerp(highRockColor, clamp((wy - 6.0) / 14.0, 0, 1));
                }

                colors[i * 3] = tmpColor.r;
                colors[i * 3 + 1] = tmpColor.g;
                colors[i * 3 + 2] = tmpColor.b;
            }

            geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
            geo.computeVertexNormals();
            this._disposables.push(geo);

            const baseMat = this._getPbrMaterial(
                'terrain_hill',
                {
                    cacheKey: 'warzone2000_west_hill_mat',
                    repeatX: 30,
                    repeatY: 80
                },
                0x5d6457,
                0.95,
                0.02
            );
            const hillMat = baseMat.clone();
            hillMat.vertexColors = true;
            this._disposables.push(hillMat);

            const hillMesh = new THREE.Mesh(geo, hillMat);
            hillMesh.name = 'WestHeightmapHillsMesh';
            hillMesh.position.set(centerX, 0, 0);
            hillMesh.receiveShadow = true;
            hillMesh.castShadow = true;

            this.groundGeometry = geo;
            this.groundMesh = hillMesh;
            this.rootGroup.add(hillMesh);
        }

        _buildWestUndergroundTunnels(THREE) {
            const tunnelGroup = new THREE.Group();
            tunnelGroup.name = 'WestUndergroundBunkerTunnels';
            this.rootGroup.add(tunnelGroup);

            const tunnelMat = this._getPbrMaterial(
                'concrete_tunnel',
                { cacheKey: 'warzone2000_tunnel_wall_mat', repeatX: 6, repeatY: 2 },
                0x454b52,
                0.86,
                0.10
            );
            const portalMat = this._getPbrMaterial(
                'concrete',
                { cacheKey: 'warzone2000_tunnel_portal_mat', repeatX: 2, repeatY: 2 },
                0x697078,
                0.88,
                0.08
            );
            const lightStripMat = new THREE.MeshBasicMaterial({ color: 0x9ec8e8 });
            this._disposables.push(lightStripMat);

            const floorY = TERRAIN_CONFIG.tunnelFloorY;
            const clearH = TERRAIN_CONFIG.tunnelClearHeight;
            const hw = TERRAIN_CONFIG.tunnelInnerHalfWidth;
            const wallT = TERRAIN_CONFIG.tunnelWallThickness;
            const roofT = TERRAIN_CONFIG.tunnelRoofThickness;
            const rampLen = TERRAIN_CONFIG.tunnelRampLength;

            const tList = WEST_TUNNEL_LAYOUT.transverseZ;
            const tMinX = WEST_TUNNEL_LAYOUT.transverseMinX;
            const tMaxX = WEST_TUNNEL_LAYOUT.transverseMaxX;
            const sX = WEST_TUNNEL_LAYOUT.spineX;
            const sMinZ = WEST_TUNNEL_LAYOUT.spineMinZ;
            const sMaxZ = WEST_TUNNEL_LAYOUT.spineMaxZ;

            const addBox = (parent, mat, x, y, z, w, h, d, registerCollider, colliderId) => {
                const geo = new THREE.BoxGeometry(w, h, d);
                this._disposables.push(geo);
                const mesh = new THREE.Mesh(geo, mat);
                mesh.position.set(x, y, z);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                parent.add(mesh);

                if (registerCollider) {
                    this.tunnelSegments.push({
                        id: colliderId,
                        minX: x - w * 0.5,
                        maxX: x + w * 0.5,
                        minY: y - h * 0.5,
                        maxY: y + h * 0.5,
                        minZ: z - d * 0.5,
                        maxZ: z + d * 0.5
                    });
                }
                return mesh;
            };

            // 1. 三條東西向橫貫混凝土隧道（於 X = -550 處留出十字交會開口）
            for (let i = 0; i < tList.length; i = i + 1) {
                const tz = tList[i];
                const totalLen = tMaxX - tMinX; // 420m
                const centerX = (tMinX + tMaxX) * 0.5; // -550

                // 隧道底板與頂板
                addBox(tunnelGroup, tunnelMat, centerX, floorY - 0.3, tz, totalLen, 0.6, (hw + wallT) * 2, false);
                addBox(
                    tunnelGroup,
                    tunnelMat,
                    centerX,
                    floorY + clearH + roofT * 0.5,
                    tz,
                    totalLen,
                    roofT,
                    (hw + wallT) * 2,
                    true,
                    'tunnel_ew_' + i + '_roof'
                );

                // 北側與南側連續混凝土牆壁（於 X = -550 ± hw 處斷開以連通南北主幹隧道）
                const westSegLen = (sX - hw) - tMinX;
                const westSegCenterX = tMinX + westSegLen * 0.5;
                const eastSegLen = tMaxX - (sX + hw);
                const eastSegCenterX = (sX + hw) + eastSegLen * 0.5;

                // 西半段南北牆
                addBox(tunnelGroup, tunnelMat, westSegCenterX, floorY + clearH * 0.5, tz - hw - wallT * 0.5, westSegLen, clearH, wallT, true, 'tunnel_ew_' + i + '_wn');
                addBox(tunnelGroup, tunnelMat, westSegCenterX, floorY + clearH * 0.5, tz + hw + wallT * 0.5, westSegLen, clearH, wallT, true, 'tunnel_ew_' + i + '_ws');
                // 東半段南北牆
                addBox(tunnelGroup, tunnelMat, eastSegCenterX, floorY + clearH * 0.5, tz - hw - wallT * 0.5, eastSegLen, clearH, wallT, true, 'tunnel_ew_' + i + '_en');
                addBox(tunnelGroup, tunnelMat, eastSegCenterX, floorY + clearH * 0.5, tz + hw + wallT * 0.5, eastSegLen, clearH, wallT, true, 'tunnel_ew_' + i + '_es');

                // 頂部工業冷光燈條（每 35m 一組，零點光源高效能照明）
                for (let lx = tMinX + 20; lx <= tMaxX - 20; lx += 35) {
                    const stripGeo = new THREE.BoxGeometry(2.6, 0.08, 0.25);
                    this._disposables.push(stripGeo);
                    const strip = new THREE.Mesh(stripGeo, lightStripMat);
                    strip.position.set(lx, floorY + clearH - 0.05, tz);
                    tunnelGroup.add(strip);
                }

                // 東西兩端地表入口門框與斜坡護牆
                this._buildTunnelPortalStructure(THREE, tunnelGroup, portalMat, tunnelMat, {
                    axis: 'x',
                    dir: 1, // 東出口（朝 +X）
                    portalX: tMaxX,
                    portalZ: tz,
                    rampLen: rampLen,
                    idPrefix: 'portal_e_' + i
                });
                this._buildTunnelPortalStructure(THREE, tunnelGroup, portalMat, tunnelMat, {
                    axis: 'x',
                    dir: -1, // 西出口（朝 -X）
                    portalX: tMinX,
                    portalZ: tz,
                    rampLen: rampLen,
                    idPrefix: 'portal_w_' + i
                });
            }

            // 2. 一條南北向主幹混凝土隧道（X = -550, Z: -480 ~ +480，貫穿三條橫貫隧道）
            const spineLen = sMaxZ - sMinZ; // 960m
            const spineCenterZ = (sMinZ + sMaxZ) * 0.5; // 0

            addBox(tunnelGroup, tunnelMat, sX, floorY - 0.3, spineCenterZ, (hw + wallT) * 2, 0.6, spineLen, false);
            addBox(
                tunnelGroup,
                tunnelMat,
                sX,
                floorY + clearH + roofT * 0.5,
                spineCenterZ,
                (hw + wallT) * 2,
                roofT,
                spineLen,
                true,
                'tunnel_ns_roof'
            );

            // 將南北主幹隧道東西側牆依 3 條橫貫隧道交會口切分為 4 段
            const zBreaks = [sMinZ];
            for (let i = 0; i < tList.length; i = i + 1) {
                zBreaks.push(tList[i] - hw);
                zBreaks.push(tList[i] + hw);
            }
            zBreaks.push(sMaxZ);

            for (let seg = 0; seg < zBreaks.length; seg += 2) {
                const z0 = zBreaks[seg];
                const z1 = zBreaks[seg + 1];
                const segLen = z1 - z0;
                if (segLen <= 0.5) continue;
                const cz = (z0 + z1) * 0.5;
                addBox(tunnelGroup, tunnelMat, sX - hw - wallT * 0.5, floorY + clearH * 0.5, cz, wallT, clearH, segLen, true, 'tunnel_ns_w_' + seg);
                addBox(tunnelGroup, tunnelMat, sX + hw + wallT * 0.5, floorY + clearH * 0.5, cz, wallT, clearH, segLen, true, 'tunnel_ns_e_' + seg);
            }

            // 南北主幹隧道頂部冷光燈條
            for (let lz = sMinZ + 24; lz <= sMaxZ - 24; lz += 36) {
                const stripGeo = new THREE.BoxGeometry(0.25, 0.08, 2.6);
                this._disposables.push(stripGeo);
                const strip = new THREE.Mesh(stripGeo, lightStripMat);
                strip.position.set(sX, floorY + clearH - 0.05, lz);
                tunnelGroup.add(strip);
            }

            // 南北兩端地表入口門框與斜坡護牆
            this._buildTunnelPortalStructure(THREE, tunnelGroup, portalMat, tunnelMat, {
                axis: 'z',
                dir: -1, // 北出口（朝 -Z）
                portalX: sX,
                portalZ: sMinZ,
                rampLen: rampLen,
                idPrefix: 'portal_n'
            });
            this._buildTunnelPortalStructure(THREE, tunnelGroup, portalMat, tunnelMat, {
                axis: 'z',
                dir: 1, // 南出口（朝 +Z）
                portalX: sX,
                portalZ: sMaxZ,
                rampLen: rampLen,
                idPrefix: 'portal_s'
            });
        }

        _buildTunnelPortalStructure(THREE, parent, portalMat, wallMat, cfg) {
            const floorY = TERRAIN_CONFIG.tunnelFloorY;
            const clearH = TERRAIN_CONFIG.tunnelClearHeight;
            const hw = TERRAIN_CONFIG.tunnelInnerHalfWidth;
            const wallT = TERRAIN_CONFIG.tunnelWallThickness;
            const rampLen = cfg.rampLen;
            const dir = cfg.dir;

            const slopeAngle = Math.atan2(Math.abs(floorY), rampLen);
            const rampHypotenuse = Math.hypot(rampLen, Math.abs(floorY));

            if (cfg.axis === 'x') {
                const midX = cfg.portalX + dir * (rampLen * 0.5);
                const midY = floorY * 0.5;

                // 斜坡混凝土路面
                const rampGeo = new THREE.BoxGeometry(rampHypotenuse, 0.4, hw * 2);
                this._disposables.push(rampGeo);
                const rampMesh = new THREE.Mesh(rampGeo, portalMat);
                rampMesh.position.set(midX, midY - 0.2, cfg.portalZ);
                rampMesh.rotation.z = dir > 0 ? slopeAngle : -slopeAngle;
                rampMesh.receiveShadow = true;
                parent.add(rampMesh);

                // 兩側垂直混凝土擋土護牆（防止玩家從側面掉入深壕）
                const sideH = Math.abs(floorY) + 1.4;
                const sideY = floorY + sideH * 0.5;
                for (let side = -1; side <= 1; side += 2) {
                    const wz = cfg.portalZ + side * (hw + wallT * 0.5);
                    const wGeo = new THREE.BoxGeometry(rampLen, sideH, wallT);
                    this._disposables.push(wGeo);
                    const wMesh = new THREE.Mesh(wGeo, wallMat);
                    wMesh.position.set(midX, sideY, wz);
                    wMesh.castShadow = true;
                    wMesh.receiveShadow = true;
                    parent.add(wMesh);

                    this.tunnelSegments.push({
                        id: cfg.idPrefix + '_side_' + (side > 0 ? 's' : 'n'),
                        minX: midX - rampLen * 0.5,
                        maxX: midX + rampLen * 0.5,
                        minY: floorY,
                        maxY: floorY + sideH,
                        minZ: wz - wallT * 0.5,
                        maxZ: wz + wallT * 0.5
                    });
                }

                // 隧道口重型混凝土門楣橫樑
                const lintelGeo = new THREE.BoxGeometry(1.6, 1.4, (hw + wallT) * 2);
                this._disposables.push(lintelGeo);
                const lintel = new THREE.Mesh(lintelGeo, portalMat);
                lintel.position.set(cfg.portalX + dir * 0.5, floorY + clearH + 0.7, cfg.portalZ);
                lintel.castShadow = true;
                parent.add(lintel);
            } else {
                const midZ = cfg.portalZ + dir * (rampLen * 0.5);
                const midY = floorY * 0.5;

                const rampGeo = new THREE.BoxGeometry(hw * 2, 0.4, rampHypotenuse);
                this._disposables.push(rampGeo);
                const rampMesh = new THREE.Mesh(rampGeo, portalMat);
                rampMesh.position.set(cfg.portalX, midY - 0.2, midZ);
                rampMesh.rotation.x = dir > 0 ? -slopeAngle : slopeAngle;
                rampMesh.receiveShadow = true;
                parent.add(rampMesh);

                const sideH = Math.abs(floorY) + 1.4;
                const sideY = floorY + sideH * 0.5;
                for (let side = -1; side <= 1; side += 2) {
                    const wx = cfg.portalX + side * (hw + wallT * 0.5);
                    const wGeo = new THREE.BoxGeometry(wallT, sideH, rampLen);
                    this._disposables.push(wGeo);
                    const wMesh = new THREE.Mesh(wGeo, wallMat);
                    wMesh.position.set(wx, sideY, midZ);
                    wMesh.castShadow = true;
                    wMesh.receiveShadow = true;
                    parent.add(wMesh);

                    this.tunnelSegments.push({
                        id: cfg.idPrefix + '_side_' + (side > 0 ? 'e' : 'w'),
                        minX: wx - wallT * 0.5,
                        maxX: wx + wallT * 0.5,
                        minY: floorY,
                        maxY: floorY + sideH,
                        minZ: midZ - rampLen * 0.5,
                        maxZ: midZ + rampLen * 0.5
                    });
                }

                const lintelGeo = new THREE.BoxGeometry((hw + wallT) * 2, 1.4, 1.6);
                this._disposables.push(lintelGeo);
                const lintel = new THREE.Mesh(lintelGeo, portalMat);
                lintel.position.set(cfg.portalX, floorY + clearH + 0.7, cfg.portalZ + dir * 0.5);
                lintel.castShadow = true;
                parent.add(lintel);
            }
        }

        _buildCentralLogisticsGround(THREE) {
            const hubWidth = TERRAIN_CONFIG.centralHubHalfX * 2; // 520m (-260 ~ +260)
            const hubLength = TERRAIN_CONFIG.worldSize;          // 2000m

            // 1. 貨櫃物流樞紐瀝青廣場基底
            const plazaGeo = new THREE.PlaneGeometry(hubWidth, hubLength);
            plazaGeo.rotateX(-Math.PI * 0.5);
            this._disposables.push(plazaGeo);

            const plazaMat = this._getPbrMaterial(
                'asphalt',
                { cacheKey: 'warzone2000_hub_asphalt', repeatX: 28, repeatY: 110 },
                0x3c4147,
                0.90,
                0.05
            );
            const plazaMesh = new THREE.Mesh(plazaGeo, plazaMat);
            plazaMesh.name = 'CentralContainerHubGround';
            plazaMesh.position.set(0, 0, 0);
            plazaMesh.receiveShadow = true;
            this.rootGroup.add(plazaMesh);

            // 2. 貫穿南北的中央主幹道（X = 0）與兩側物流通道（X = ±145）
            const mainRoadMat = this._getPbrMaterial(
                'asphalt_road',
                { cacheKey: 'warzone2000_ns_main_road', repeatX: 1, repeatY: 96 },
                0x43484f,
                0.88,
                0.06
            );

            const nsRoads = [
                { x: 0.0, width: 22.0 },
                { x: -145.0, width: 14.0 },
                { x: 145.0, width: 14.0 }
            ];
            for (let i = 0; i < nsRoads.length; i = i + 1) {
                const rCfg = nsRoads[i];
                const rGeo = new THREE.PlaneGeometry(rCfg.width, hubLength);
                rGeo.rotateX(-Math.PI * 0.5);
                this._disposables.push(rGeo);
                const rMesh = new THREE.Mesh(rGeo, mainRoadMat);
                rMesh.position.set(rCfg.x, 0.012, 0);
                rMesh.receiveShadow = true;
                this.rootGroup.add(rMesh);
            }

            // 3. 東西向戰術十字交火通道（Z = -600, -300, 0, +300, +600，橫跨全圖三區）
            const ewRoadMat = this._getPbrMaterial(
                'asphalt_road',
                { cacheKey: 'warzone2000_ew_cross_road', repeatX: 1, repeatY: 60 },
                0x43484f,
                0.88,
                0.06
            );
            const crossRoadZ = [-600.0, -300.0, 0.0, 300.0, 600.0];
            for (let i = 0; i < crossRoadZ.length; i = i + 1) {
                const cz = crossRoadZ[i];
                const ewGeo = new THREE.PlaneGeometry(16.0, 1260.0); // 從 X = -260 延伸至 X = +1000
                ewGeo.rotateX(-Math.PI * 0.5);
                ewGeo.rotateY(Math.PI * 0.5);
                this._disposables.push(ewGeo);

                const ewMesh = new THREE.Mesh(ewGeo, ewRoadMat);
                ewMesh.position.set(370.0, 0.015, cz);
                ewMesh.receiveShadow = true;
                this.rootGroup.add(ewMesh);
            }
        }

        _buildEastUrbanGridGround(THREE) {
            const eastMinX = TERRAIN_CONFIG.eastUrbanMinX;   // +260
            const eastMaxX = TERRAIN_CONFIG.worldHalfSize;   // +1000
            const width = eastMaxX - eastMinX;               // 740m
            const length = TERRAIN_CONFIG.worldSize;         // 2000m
            const centerX = (eastMinX + eastMaxX) * 0.5;     // +630

            const urbanGeo = new THREE.PlaneGeometry(width, length);
            urbanGeo.rotateX(-Math.PI * 0.5);
            this._disposables.push(urbanGeo);

            const urbanMat = this._getPbrMaterial(
                'floor_concrete',
                { cacheKey: 'warzone2000_east_urban_base', repeatX: 46, repeatY: 125 },
                0x565d66,
                0.88,
                0.08
            );

            const urbanMesh = new THREE.Mesh(urbanGeo, urbanMat);
            urbanMesh.name = 'EastSteppedBuildingsGround';
            urbanMesh.position.set(centerX, 0, 0);
            urbanMesh.receiveShadow = true;
            this.rootGroup.add(urbanMesh);

            // 東側二維網格建築群南北向街道（X = 420, 620, 820）
            const avenueMat = this._getPbrMaterial(
                'asphalt_road',
                { cacheKey: 'warzone2000_east_avenue', repeatX: 1, repeatY: 96 },
                0x43484f,
                0.88,
                0.06
            );
            const avenuesX = [420.0, 620.0, 820.0];
            for (let i = 0; i < avenuesX.length; i = i + 1) {
                const avGeo = new THREE.PlaneGeometry(16.0, length);
                avGeo.rotateX(-Math.PI * 0.5);
                this._disposables.push(avGeo);
                const avMesh = new THREE.Mesh(avGeo, avenueMat);
                avMesh.position.set(avenuesX[i], 0.013, 0);
                avMesh.receiveShadow = true;
                this.rootGroup.add(avMesh);
            }
        }

        _populateTerrainSpawnAnchors() {
            const pts = [];

            // 1. 中央貨櫃樞紐戰術通道與十字路口點位
            const hubCoords = [
                [0, -450], [0, -150], [0, 150], [0, 450],
                [-145, -300], [-145, 0], [-145, 300],
                [145, -300], [145, 0], [145, 300],
                [-75, -600], [75, -600], [-75, 600], [75, 600]
            ];
            for (let i = 0; i < hubCoords.length; i = i + 1) {
                pts.push({
                    x: hubCoords[i][0],
                    y: 0.0,
                    z: hubCoords[i][1],
                    sector: 'central_container_hub'
                });
            }

            // 2. 東側階梯建築群街區路口點位
            const eastX = [420, 620, 820];
            const eastZ = [-600, -300, 0, 300, 600];
            for (let ix = 0; ix < eastX.length; ix = ix + 1) {
                for (let iz = 0; iz < eastZ.length; iz = iz + 1) {
                    pts.push({
                        x: eastX[ix],
                        y: 0.0,
                        z: eastZ[iz],
                        sector: 'east_stepped_buildings'
                    });
                }
            }

            // 3. 西側丘陵地表高地與地下掩體隧道點位
            const westSurfaceCoords = [
                [-310, -160], [-310, 160], [-440, -420], [-440, 420],
                [-660, -180], [-660, 180], [-840, -320], [-840, 0], [-840, 320]
            ];
            for (let i = 0; i < westSurfaceCoords.length; i = i + 1) {
                const wx = westSurfaceCoords[i][0];
                const wz = westSurfaceCoords[i][1];
                pts.push({
                    x: wx,
                    y: this.getHeightAt(wx, wz),
                    z: wz,
                    sector: 'west_hills_bunkers'
                });
            }

            // 地下混凝土隧道交會點位
            const tunnelCoords = [
                [-550, -320], [-550, 0], [-550, 320],
                [-430, 0], [-670, 0], [-550, -160], [-550, 160]
            ];
            for (let i = 0; i < tunnelCoords.length; i = i + 1) {
                pts.push({
                    x: tunnelCoords[i][0],
                    y: TERRAIN_CONFIG.tunnelFloorY,
                    z: tunnelCoords[i][1],
                    sector: 'west_underground_tunnel'
                });
            }

            this.spawnPoints = pts;
        }

        // ====================================================================
        // B. 保留：既有室內靶場與舊版微型街道生成邏輯
        // ====================================================================
        _buildRangeEpoxyFloor() {
            const THREE = global.THREE;
            const epoxyTex = createEpoxyFloorTexture(THREE, this._disposables);

            const width = TERRAIN_CONFIG.rangeHalfWidth * 2;
            const length = TERRAIN_CONFIG.rangeFrontZ - TERRAIN_CONFIG.rangeBackZ;
            const centerZ = (TERRAIN_CONFIG.rangeFrontZ + TERRAIN_CONFIG.rangeBackZ) * 0.5;

            const geo = new THREE.PlaneGeometry(width, length);
            geo.rotateX(-Math.PI * 0.5);
            this._disposables.push(geo);

            const mat = new THREE.MeshStandardMaterial({
                color: 0x1c2026,
                map: epoxyTex,
                roughness: 0.34,
                metalness: 0.42
            });
            this._disposables.push(mat);

            const mesh = new THREE.Mesh(geo, mat);
            mesh.name = 'IndoorRangeEpoxyFloor';
            mesh.position.set(0, 0, centerZ);
            mesh.receiveShadow = true;

            this.groundGeometry = geo;
            this.groundMesh = mesh;
            this.rootGroup.add(mesh);

            // 靶道距離標線（10m / 20m / 30m / 40m）
            const stripeMat = new THREE.MeshStandardMaterial({
                color: 0x383e46,
                roughness: 0.5,
                metalness: 0.3
            });
            this._disposables.push(stripeMat);

            const markerZList = [-5.0, -15.0, -25.0, -35.0];
            for (let i = 0; i < markerZList.length; i++) {
                const sGeo = new THREE.PlaneGeometry(width - 0.8, 0.08);
                sGeo.rotateX(-Math.PI * 0.5);
                this._disposables.push(sGeo);
                const sMesh = new THREE.Mesh(sGeo, stripeMat);
                sMesh.position.set(0, 0.004, markerZList[i]);
                sMesh.receiveShadow = true;
                this.rootGroup.add(sMesh);
            }
        }

        _buildLegacyStreetGround() {
            const THREE = global.THREE;
            const size = TERRAIN_CONFIG.legacyGroundHalfSize * 2;
            const segs = TERRAIN_CONFIG.legacyGridSegments;

            const geo = new THREE.PlaneGeometry(size, size, segs, segs);
            geo.rotateX(-Math.PI * 0.5);

            const posAttr = geo.attributes.position;
            const vertexCount = posAttr.count;
            const colors = new Float32Array(vertexCount * 3);

            const roadColor = new THREE.Color(0x9ea4ad);
            const rubbleColor = new THREE.Color(0x7c8187);
            const tmpColor = new THREE.Color();

            for (let i = 0; i < vertexCount; i++) {
                const vx = posAttr.getX(i);
                const vz = posAttr.getZ(i);
                const vy = computeStreetGroundHeight(vx, vz);
                posAttr.setY(i, vy);

                const roadFactor = smoothstep(5.5, 13.0, Math.abs(vx));
                tmpColor.copy(roadColor).lerp(rubbleColor, roadFactor);
                colors[i * 3] = tmpColor.r;
                colors[i * 3 + 1] = tmpColor.g;
                colors[i * 3 + 2] = tmpColor.b;
            }

            geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
            geo.computeVertexNormals();
            this._disposables.push(geo);

            const asphaltTex = createRuinedAsphaltTexture(THREE, this._disposables);
            const material = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: asphaltTex,
                vertexColors: true,
                roughness: 0.86,
                metalness: 0.12
            });
            this._disposables.push(material);

            const mesh = new THREE.Mesh(geo, material);
            mesh.name = 'WarzoneRuinedStreetGround';
            mesh.receiveShadow = true;

            this.groundGeometry = geo;
            this.groundMesh = mesh;
            this.rootGroup.add(mesh);

            const dashMat = new THREE.MeshStandardMaterial({
                color: 0x8e8664,
                roughness: 0.85,
                metalness: 0.05
            });
            this._disposables.push(dashMat);
            const dashGeo = new THREE.PlaneGeometry(0.18, 2.4);
            dashGeo.rotateX(-Math.PI * 0.5);
            this._disposables.push(dashGeo);

            for (let z = 14; z >= -28; z -= 6) {
                if (z === -2) continue;
                const dash = new THREE.Mesh(dashGeo, dashMat);
                dash.position.set(0, this.getHeightAt(0, z) + 0.015, z);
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
                for (let i = 0; i < this.registeredColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];

            if (this.currentMapId === 'firing_range') {
                const hw = TERRAIN_CONFIG.rangeHalfWidth;
                const frontZ = TERRAIN_CONFIG.rangeFrontZ;
                const backZ = TERRAIN_CONFIG.rangeBackZ;
                const bounds = [
                    { id: 'range_bound_n', minX: -hw, maxX: hw, minY: -1, maxY: 6, minZ: backZ - 1, maxZ: backZ },
                    { id: 'range_bound_s', minX: -hw, maxX: hw, minY: -1, maxY: 6, minZ: frontZ, maxZ: frontZ + 1 },
                    { id: 'range_bound_w', minX: -hw - 1, maxX: -hw, minY: -1, maxY: 6, minZ: backZ, maxZ: frontZ },
                    { id: 'range_bound_e', minX: hw, maxX: hw + 1, minY: -1, maxY: 6, minZ: backZ, maxZ: frontZ }
                ];
                for (let i = 0; i < bounds.length; i++) {
                    const b = bounds[i];
                    this.physics.addBoxCollider({
                        id: b.id,
                        minX: b.minX,
                        maxX: b.maxX,
                        minY: b.minY,
                        maxY: b.maxY,
                        minZ: b.minZ,
                        maxZ: b.maxZ,
                        surfaceType: 'concrete',
                        blocksMovement: true,
                        blocksBullets: false,
                        isDynamic: false
                    });
                    this.registeredColliderIds.push(b.id);
                }
                return;
            }

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                const half = 26.0;
                const h = 6.0;
                const thick = 1.2;
                const wallBoxes = [
                    { id: 'street_bound_n', minX: -half, maxX: half, minY: -1, maxY: h, minZ: -34 - thick, maxZ: -34 },
                    { id: 'street_bound_s', minX: -half, maxX: half, minY: -1, maxY: h, minZ: 24, maxZ: 24 + thick },
                    { id: 'street_bound_w', minX: -half - thick, maxX: -half, minY: -1, maxY: h, minZ: -34, maxZ: 24 },
                    { id: 'street_bound_e', minX: half, maxX: half + thick, minY: -1, maxY: h, minZ: -34, maxZ: 24 }
                ];
                for (let i = 0; i < wallBoxes.length; i++) {
                    const wb = wallBoxes[i];
                    this.physics.addBoxCollider({
                        id: wb.id,
                        minX: wb.minX,
                        maxX: wb.maxX,
                        minY: wb.minY,
                        maxY: wb.maxY,
                        minZ: wb.minZ,
                        maxZ: wb.maxZ,
                        surfaceType: 'concrete',
                        blocksMovement: true,
                        blocksBullets: false,
                        isDynamic: false
                    });
                    this.registeredColliderIds.push(wb.id);
                }
                return;
            }

            // 2000x2000 戰場四向空氣邊界牆（±1000m）
            const half = TERRAIN_CONFIG.worldHalfSize;
            const h = 80.0;
            const thick = 4.0;
            const perimeterBoxes = [
                { id: 'wz2000_bound_n', minX: -half, maxX: half, minY: -20, maxY: h, minZ: -half - thick, maxZ: -half },
                { id: 'wz2000_bound_s', minX: -half, maxX: half, minY: -20, maxY: h, minZ: half, maxZ: half + thick },
                { id: 'wz2000_bound_w', minX: -half - thick, maxX: -half, minY: -20, maxY: h, minZ: -half, maxZ: half },
                { id: 'wz2000_bound_e', minX: half, maxX: half + thick, minY: -20, maxY: h, minZ: -half, maxZ: half }
            ];
            for (let i = 0; i < perimeterBoxes.length; i = i + 1) {
                const pb = perimeterBoxes[i];
                this.physics.addBoxCollider({
                    id: pb.id,
                    minX: pb.minX,
                    maxX: pb.maxX,
                    minY: pb.minY,
                    maxY: pb.maxY,
                    minZ: pb.minZ,
                    maxZ: pb.maxZ,
                    surfaceType: 'concrete',
                    blocksMovement: true,
                    blocksBullets: false,
                    isDynamic: false
                });
                this.registeredColliderIds.push(pb.id);
            }

            // 註冊西側地下混凝土隧道牆體與頂板 AABB 碰撞箱（擋住子彈與角色穿牆）
            for (let i = 0; i < this.tunnelSegments.length; i = i + 1) {
                const seg = this.tunnelSegments[i];
                const colId = seg.id || ('wz2000_tunnel_col_' + i);
                this.physics.addBoxCollider({
                    id: colId,
                    minX: seg.minX,
                    maxX: seg.maxX,
                    minY: seg.minY,
                    maxY: seg.maxY,
                    minZ: seg.minZ,
                    maxZ: seg.maxZ,
                    surfaceType: 'concrete',
                    blocksMovement: true,
                    blocksBullets: true,
                    isDynamic: false
                });
                this.registeredColliderIds.push(colId);
            }
        }

        // ====================================================================
        // D. 公開空間查詢與隨機刷怪點位介面
        // ====================================================================
        getHeightAt(x, z) {
            if (this.currentMapId === 'firing_range') {
                return 0;
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return computeStreetGroundHeight(x, z);
            }
            return this._sampleHeightmapBilinear(x, z);
        }

        /**
         * 立體表面高度查詢（支援西側地下掩體隧道內部與地表丘陵雙層判定）
         */
        getSurfaceHeightAt(x, currentY, z) {
            if (this.currentMapId === 'firing_range') {
                return 0;
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return computeStreetGroundHeight(x, z);
            }

            if (x < TERRAIN_CONFIG.westHillMaxX) {
                const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
                if (tunnelInfo) {
                    if (tunnelInfo.kind === 'portal') {
                        return tunnelInfo.floorY;
                    }
                    if (tunnelInfo.kind === 'shaft' && typeof currentY === 'number' && currentY < -0.8) {
                        return tunnelInfo.floorY;
                    }
                }
            }

            return this._sampleHeightmapBilinear(x, z);
        }

        isInsideTunnel(x, y, z) {
            if (this.currentMapId === 'firing_range' || x >= TERRAIN_CONFIG.westHillMaxX) {
                return false;
            }
            const info = evaluateTunnelPortalAndShaft(x, z);
            if (!info || info.kind !== 'shaft') return false;
            const floorY = TERRAIN_CONFIG.tunnelFloorY;
            const ceilY = floorY + TERRAIN_CONFIG.tunnelClearHeight;
            return typeof y === 'number' && y >= floorY - 0.5 && y <= ceilY;
        }

        getSurfaceTypeAt(x, z) {
            if (this.currentMapId === 'firing_range') {
                return 'concrete';
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return Math.abs(x) <= 7.5 ? 'concrete' : 'dirt';
            }
            if (x < TERRAIN_CONFIG.westHillMaxX) {
                const tunnelInfo = evaluateTunnelPortalAndShaft(x, z);
                if (tunnelInfo && (tunnelInfo.kind === 'shaft' || tunnelInfo.kind === 'portal')) {
                    return 'concrete';
                }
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
            for (let i = pool.length - 1; i > 0; i = i - 1) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = pool[i];
                pool[i] = pool[j];
                pool[j] = tmp;
            }
            if (!playerPos || typeof playerPos.x !== 'number') {
                return pool.slice(0, count || pool.length);
            }
            const filtered = pool.filter(function (pt) {
                return Math.hypot(pt.x - playerPos.x, pt.z - playerPos.z) >= 35.0;
            });
            return filtered.slice(0, count || filtered.length);
        }

        clear() {
            if (this.physics && typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];

            for (let i = 0; i < this._disposables.length; i++) {
                const d = this._disposables[i];
                if (d && typeof d.dispose === 'function') {
                    d.dispose();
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
            for (let i = 0; i < this._unsubscribers.length; i++) {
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
        computeStreetGroundHeight: computeStreetGroundHeight
    };

    TacticalWarfare.MapTerrainGround = mapTerrainGroundInstance;
    TacticalWarfare.registerModule('09_map_terrain_ground', moduleExport);
})(window);

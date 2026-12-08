/**
 * ============================================================================
 * 11_map_props_covers.js
 * 多地圖戰術道具、掩體工事、高爆油桶與補給系統
 * ============================================================================
 * 職責與架構：
 * 1. 完整保留室內靶場（firing_range）4 靶道射擊台／天花板軌道／紙靶與鋼靶機制
 * 2. 完整保留經典殘破街道（warzone_ruined_street_legacy）既有掩體、油桶與補給點
 * 3. 支援 2000 × 2000 都市戰場（warzone_industrial_2000，X, Z ∈ [-1000, +1000]，20×20 共 400 區塊）：
 *    - 嚴格遵守四大建築工程級約束（4.0 單位結構模數對齊、重力落地承重、動線淨空、標準化掩體開孔尺度）
 *    - 完整覆蓋七大都市分區與核心地標（含高架橋面 y=10.8、退台露台、貨櫃通道、西側地下隧道 y=-5.6）
 *    - 採用 THREE.InstancedMesh 幾何合批渲染與 2D 空間雜湊網格（SpatialCoverGrid）實現高效碰撞與射線查詢
 * ============================================================================
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('11_map_props_covers.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    // ========================================================================
    // 1. 常數、四大建築工程模數與既有地圖配置表
    // ========================================================================

    const LANE_X_LIST = Object.freeze([-6.6, -2.2, 2.2, 6.6]);
    const TARGET_Z_LIST = Object.freeze([-12.0, -22.0, -34.0]);

    // 與 09_map_terrain_ground.js 及 10_map_buildings.js 完全對齊的四大建築工程模數
    const ARCHITECT_CONSTRAINTS = Object.freeze({
        blockSize: 100.0,
        gridCount: 20,
        roadWidth: 12.0,
        sidewalkWidth: 4.0,
        buildableSize: 68.0,
        moduleSize: 4.0,
        structuralCells: 17,
        wallThickness: 0.4,
        columnSize: 0.6,
        floorHeight: 3.6,
        shopFloorHeight: 4.2,
        coreCells: 2,
        doorWidth: 1.2,
        doorHeight: 2.2,
        windowSillY: 1.0,
        windowWidth: 2.4,
        windowHeight: 1.8,
        parapetHeight: 1.2,
        glassRailHeight: 1.1,
        balconyDepth: 1.2,
        mixedInnerAlleyWidth: 8.0,
        containerAisleWidth: 3.2,
        viaductHeight: 10.8,
        viaductWidth: 16.0,
        viaductPierSpacing: 32.0,
        perimeterWallHeight: 14.4
    });

    const BATTLEFIELD_BOUNDS = Object.freeze({
        size: 2000.0,
        halfSize: 1000.0,
        minX: -1000.0,
        maxX: 1000.0,
        minZ: -1000.0,
        maxZ: 1000.0,
        spatialCellSize: 50.0
    });

    const DISTRICT_TYPES = Object.freeze({
        CORE_LANDMARK: 'core_skyline_landmark',
        FINANCIAL_CBD: 'skyscraper_financial_cbd',
        MIXED_COMMERCIAL: 'high_density_mixed_use',
        TECH_TERRACED: 'modern_tech_terraced_park',
        CONTAINER_PORT: 'coastal_container_port',
        VIADUCT_CORRIDOR: 'urban_viaduct_corridor',
        CIVIC_PLAZA: 'civic_center_plaza'
    });

    const WEST_TUNNEL_LAYOUT = Object.freeze({
        transverseZ: Object.freeze([-450.0, 0.0, 450.0]),
        transverseMinX: -970.0,
        transverseMaxX: -730.0,
        spineX: -850.0,
        spineMinZ: -480.0,
        spineMaxZ: 480.0,
        floorY: -5.6
    });

    // 保留舊版殘破街道掩體、油桶與補給點配置表（100% 向後相容）
    const STREET_CRATE_DEFS = Object.freeze([
        { id: 'street_crate_s_w', x: -5.2, z: 6.5, w: 1.4, h: 1.1, d: 1.4, rotY: 0.18, kind: 'wood', surfaceType: 'wood' },
        { id: 'street_crate_s_e', x: 5.4, z: 5.5, w: 1.4, h: 1.1, d: 1.4, rotY: -0.24, kind: 'wood', surfaceType: 'wood' },
        { id: 'street_crate_m_w', x: -6.4, z: -5.5, w: 1.5, h: 1.15, d: 1.5, rotY: 0.28, kind: 'wood', surfaceType: 'wood' },
        { id: 'street_crate_m_e', x: 6.2, z: -7.5, w: 1.5, h: 1.15, d: 1.5, rotY: -0.16, kind: 'wood', surfaceType: 'wood' },
        { id: 'street_barrier_n_w', x: -7.8, z: -18.5, w: 2.6, h: 1.05, d: 0.95, rotY: 0.1, kind: 'metal', surfaceType: 'metal' },
        { id: 'street_barrier_n_e', x: 7.8, z: -18.5, w: 2.6, h: 1.05, d: 0.95, rotY: -0.1, kind: 'metal', surfaceType: 'metal' }
    ]);

    const STREET_BARREL_DEFS = Object.freeze([
        { id: 'street_barrel_1', x: -2.4, z: -3.5, hp: 35, radius: 8.5, maxDamage: 220 },
        { id: 'street_barrel_2', x: 2.8, z: -11.5, hp: 35, radius: 8.5, maxDamage: 220 },
        { id: 'street_barrel_3', x: -7.2, z: -12.5, hp: 35, radius: 8.5, maxDamage: 220 },
        { id: 'street_barrel_4', x: 7.2, z: 1.5, hp: 35, radius: 8.5, maxDamage: 220 }
    ]);

    const STREET_PICKUP_DEFS = Object.freeze([
        { id: 'street_pickup_1', x: 0.0, z: -6.0, type: 'supply', ammoRatio: 0.5, plates: 1, healAmount: 25 },
        { id: 'street_pickup_2', x: -4.2, z: -14.5, type: 'armor_plate', ammoRatio: 0.25, plates: 2, healAmount: 15 },
        { id: 'street_pickup_3', x: 4.2, z: -14.5, type: 'medkit', ammoRatio: 0.25, plates: 1, healAmount: 40 }
    ]);

    const BARREL_RADIUS = 0.52;
    const BARREL_HEIGHT = 1.35;
    const PICKUP_COLLECT_RADIUS = 1.65;

    // ========================================================================
    // 2. 確定性數學工具、模數對齊與 2D 空間雜湊網格
    // ========================================================================

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function snapToModule(val, step) {
        const mod = step || ARCHITECT_CONSTRAINTS.moduleSize;
        return Math.round(val / mod) * mod;
    }

    function hash2D(ix, iz, seed) {
        const s = seed || 0;
        let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(s, 1442695041);
        n = (n ^ (n >>> 13)) >>> 0;
        n = Math.imul(n, 1274126177) >>> 0;
        return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    }

    function computeRotatedAABB(x, baseY, z, width, height, depth, rotY) {
        const hw = width * 0.5;
        const hd = depth * 0.5;
        const cos = Math.abs(Math.cos(rotY || 0));
        const sin = Math.abs(Math.sin(rotY || 0));
        const extX = hw * cos + hd * sin;
        const extZ = hw * sin + hd * cos;
        return {
            minX: x - extX,
            maxX: x + extX,
            minY: baseY,
            maxY: baseY + height,
            minZ: z - extZ,
            maxZ: z + extZ
        };
    }

    function classifyGridCell(gx, gz) {
        const cx = clamp(Math.floor(gx), 0, 19);
        const cz = clamp(Math.floor(gz), 0, 19);

        // 0. 中央 2×2 核心地標【蒼穹通訊塔與環形金融中心】
        if ((cx === 9 || cx === 10) && (cz === 9 || cz === 10)) {
            return DISTRICT_TYPES.CORE_LANDMARK;
        }

        // 6. 市政中心廣場節點（高架橋交叉節點與中央四向主軸廣場）
        const isViaductX = cx === 4 || cx === 5 || cx === 14 || cx === 15;
        const isViaductZ = cz === 4 || cz === 5 || cz === 14 || cz === 15;
        if (isViaductX && isViaductZ) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        if ((cx === 9 || cx === 10) && (cz === 6 || cz === 13)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }
        if ((cz === 9 || cz === 10) && (cx === 6 || cx === 13)) {
            return DISTRICT_TYPES.CIVIC_PLAZA;
        }

        // 4. 臨海自動化貨櫃港口與工業倉儲區（西側 Grid cx <= 5）
        if (cx <= 5) {
            return DISTRICT_TYPES.CONTAINER_PORT;
        }

        // 1. 摩天商業金融區（中央地標四周 Grid 7..12 × 7..12）
        if (cx >= 7 && cx <= 12 && cz >= 7 && cz <= 12) {
            return DISTRICT_TYPES.FINANCIAL_CBD;
        }

        // 3. 現代科技園區與退台式公寓（北側 Grid cz <= 6, cx >= 6）
        if (cz <= 6 && cx >= 6) {
            return DISTRICT_TYPES.TECH_TERRACED;
        }

        // 2. 高密度商住混合區（東側與南側）
        return DISTRICT_TYPES.MIXED_COMMERCIAL;
    }

    class SpatialCoverGrid {
        constructor(cellSize) {
            this.cellSize = cellSize || 50.0;
            this.cells = new Map();
            this._seenStamp = 1;
        }

        clear() {
            this.cells.clear();
            this._seenStamp = 1;
        }

        insert(entry) {
            if (!entry || !entry.aabb) return;
            const b = entry.aabb;
            const minCx = Math.floor(b.minX / this.cellSize);
            const maxCx = Math.floor(b.maxX / this.cellSize);
            const minCz = Math.floor(b.minZ / this.cellSize);
            const maxCz = Math.floor(b.maxZ / this.cellSize);

            for (let cx = minCx; cx <= maxCx; cx++) {
                for (let cz = minCz; cz <= maxCz; cz++) {
                    const key = cx + ',' + cz;
                    let bucket = this.cells.get(key);
                    if (!bucket) {
                        bucket = [];
                        this.cells.set(key, bucket);
                    }
                    bucket.push(entry);
                }
            }
        }

        queryAABB(minX, minZ, maxX, maxZ) {
            const out = [];
            const stamp = ++this._seenStamp;
            const minCx = Math.floor(minX / this.cellSize);
            const maxCx = Math.floor(maxX / this.cellSize);
            const minCz = Math.floor(minZ / this.cellSize);
            const maxCz = Math.floor(maxZ / this.cellSize);

            for (let cx = minCx; cx <= maxCx; cx++) {
                for (let cz = minCz; cz <= maxCz; cz++) {
                    const bucket = this.cells.get(cx + ',' + cz);
                    if (!bucket) continue;
                    for (let i = 0; i < bucket.length; i++) {
                        const item = bucket[i];
                        if (item._qStamp === stamp) continue;
                        item._qStamp = stamp;
                        const b = item.aabb;
                        if (b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) {
                            out.push(item);
                        }
                    }
                }
            }
            return out;
        }

        raycast(origin, direction, maxDistance) {
            if (!origin || !direction) return null;
            const maxDist = maxDistance > 0 ? maxDistance : 1200.0;
            const dx = direction.x || 0;
            const dy = direction.y || 0;
            const dz = direction.z || 0;
            const len = Math.hypot(dx, dy, dz);
            if (len < 1e-6) return null;

            const invLen = 1.0 / len;
            const rdx = dx * invLen;
            const rdy = dy * invLen;
            const rdz = dz * invLen;

            const endX = origin.x + rdx * maxDist;
            const endZ = origin.z + rdz * maxDist;
            const candidates = this.queryAABB(
                Math.min(origin.x, endX) - 2.0,
                Math.min(origin.z, endZ) - 2.0,
                Math.max(origin.x, endX) + 2.0,
                Math.max(origin.z, endZ) + 2.0
            );

            let bestDist = maxDist;
            let bestCollider = null;

            for (let i = 0; i < candidates.length; i++) {
                const item = candidates[i];
                if (!item.blocksBullets) continue;
                const b = item.aabb;

                let tmin = 0.0;
                let tmax = bestDist;

                if (Math.abs(rdx) < 1e-8) {
                    if (origin.x < b.minX || origin.x > b.maxX) continue;
                } else {
                    const invX = 1.0 / rdx;
                    let t1 = (b.minX - origin.x) * invX;
                    let t2 = (b.maxX - origin.x) * invX;
                    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
                    tmin = Math.max(tmin, t1);
                    tmax = Math.min(tmax, t2);
                    if (tmin > tmax) continue;
                }

                if (Math.abs(rdy) < 1e-8) {
                    if (origin.y < b.minY || origin.y > b.maxY) continue;
                } else {
                    const invY = 1.0 / rdy;
                    let t1 = (b.minY - origin.y) * invY;
                    let t2 = (b.maxY - origin.y) * invY;
                    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
                    tmin = Math.max(tmin, t1);
                    tmax = Math.min(tmax, t2);
                    if (tmin > tmax) continue;
                }

                if (Math.abs(rdz) < 1e-8) {
                    if (origin.z < b.minZ || origin.z > b.maxZ) continue;
                } else {
                    const invZ = 1.0 / rdz;
                    let t1 = (b.minZ - origin.z) * invZ;
                    let t2 = (b.maxZ - origin.z) * invZ;
                    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
                    tmin = Math.max(tmin, t1);
                    tmax = Math.min(tmax, t2);
                    if (tmin > tmax) continue;
                }

                if (tmin >= 0 && tmin < bestDist) {
                    bestDist = tmin;
                    bestCollider = item;
                }
            }

            if (!bestCollider) return null;
            return {
                distance: bestDist,
                point: {
                    x: origin.x + rdx * bestDist,
                    y: origin.y + rdy * bestDist,
                    z: origin.z + rdz * bestDist
                },
                collider: bestCollider
            };
        }
    }

    // ========================================================================
    // 3. 程序化貼圖工具（保留靶場橡膠墊與人形紙靶貼圖）
    // ========================================================================

    function createRubberMatTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#1b1d20';
        ctx.fillRect(0, 0, size, size);

        for (let y = 8; y < size; y += 16) {
            for (let x = 8; x < size; x += 16) {
                ctx.fillStyle = '#2b2f35';
                ctx.fillRect(x, y, 6, 6);
            }
        }
        for (let i = 0; i < 420; i++) {
            const sx = (i * 53) % size;
            const sy = (i * 97) % size;
            ctx.fillStyle = i % 3 === 0 ? 'rgba(130,138,148,0.16)' : 'rgba(10,12,14,0.35)';
            ctx.fillRect(sx, sy, 14, 2);
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(2, 2);
        disposables.push(tex);
        return tex;
    }

    function createPaperTargetTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const w = 256;
        const h = 512;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#b9a37e';
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = '#383228';
        ctx.lineWidth = 4;
        ctx.strokeRect(10, 10, w - 20, h - 20);

        ctx.fillStyle = 'rgba(42, 38, 32, 0.78)';
        ctx.beginPath();
        ctx.arc(w * 0.5, 92, 32, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(w * 0.5 - 52, 132, 104, 155, 16);
        } else {
            ctx.rect(w * 0.5 - 52, 132, 104, 155);
        }
        ctx.fill();

        ctx.fillRect(w * 0.5 - 46, 287, 38, 175);
        ctx.fillRect(w * 0.5 + 8, 287, 38, 175);

        ctx.strokeStyle = '#6e2822';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(w * 0.5, 92, 18, 0, Math.PI * 2);
        ctx.stroke();

        ctx.beginPath();
        ctx.ellipse(w * 0.5, 195, 32, 46, 0, 0, Math.PI * 2);
        ctx.stroke();

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        disposables.push(tex);
        return tex;
    }

    function createSandbagTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#8b7b5e';
        ctx.fillRect(0, 0, size, size);

        // 編織粗麻紋理與層疊沙包接縫
        ctx.strokeStyle = 'rgba(48, 42, 31, 0.48)';
        ctx.lineWidth = 2;
        for (let row = 0; row < 4; row++) {
            const y = row * 32;
            ctx.strokeRect(1, y + 1, size - 2, 30);
            const offset = (row % 2) * 32;
            ctx.beginPath();
            ctx.moveTo(64 + offset - 32, y);
            ctx.lineTo(64 + offset - 32, y + 32);
            ctx.stroke();
        }
        for (let i = 0; i < 360; i++) {
            const sx = (i * 41) % size;
            const sy = (i * 73) % size;
            ctx.fillStyle = i % 2 === 0 ? 'rgba(255,245,220,0.08)' : 'rgba(28,24,18,0.14)';
            ctx.fillRect(sx, sy, 3, 2);
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        disposables.push(tex);
        return tex;
    }

    // ========================================================================
    // 4. 主類別：MapPropsCovers
    // ========================================================================

    class MapPropsCovers {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.terrain = null;
            this.buildings = null;
            this.textureFactory = null;
            this.currentMapId = 'warzone_industrial_2000';

            this.rootGroup = null;
            this.props = [];
            this.barrels = [];
            this.pickups = [];
            this.spawnPoints = [];
            this.registeredStaticColliderIds = [];
            this.spatialGrid = new SpatialCoverGrid(BATTLEFIELD_BOUNDS.spatialCellSize);

            this._nextPickupSeq = 1;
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

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('11_map_props_covers.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.terrain = opts.terrain || TacticalWarfare.MapTerrainGround || null;
            this.buildings = opts.buildings || TacticalWarfare.MapBuildings || null;
            this.textureFactory = opts.pbrFactory || opts.textureFactory || TacticalWarfare.PBRTextureFactory || null;
            this.currentMapId = this._resolveMapId(opts.mapId);

            if (!this.scene) {
                throw new Error('11_map_props_covers.js 找不到有效的 Three.js Scene');
            }

            this._rebuildForCurrentMap();

            if (this.physics && typeof this.physics.setProviders === 'function') {
                this.physics.setProviders({
                    getExplosives: () => this.getActiveExplosives()
                });
            }

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        setMap(mapId, opts) {
            const nextId = this._resolveMapId(mapId);
            if (!this.scene) return this;
            if (opts) {
                if (opts.terrain) this.terrain = opts.terrain;
                if (opts.buildings) this.buildings = opts.buildings;
                if (opts.pbrFactory || opts.textureFactory) {
                    this.textureFactory = opts.pbrFactory || opts.textureFactory;
                }
            }
            this.currentMapId = nextId;
            this._rebuildForCurrentMap();
            return this;
        }

        _rebuildForCurrentMap() {
            const THREE = global.THREE;
            this.clear();

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = this.currentMapId === 'firing_range'
                ? 'IndoorShootingRangeProps'
                : (this.currentMapId === 'warzone_ruined_street_legacy'
                    ? 'WarzoneRuinedStreetProps'
                    : 'WarzoneUrban2000PropsCovers');
            this.scene.add(this.rootGroup);

            if (this.currentMapId === 'firing_range') {
                this._buildShootingBenchesAndRails();
                this._registerStaticColliders();
                this.spawnBarrels();
                this.spawnInitialPickups();
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this._buildStreetCratesAndBarriers();
                this._registerStaticColliders();
                this.spawnBarrels();
                this.spawnInitialPickups();
            } else {
                this._buildUrban2000TacticalPropsAndCovers();
                this._registerStaticColliders();
                this.spawnBarrels();
                this.spawnInitialPickups();
            }
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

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

            if (Events.EXPLOSION_TRIGGERED) {
                this._unsubscribers.push(
                    EventBus.on(Events.EXPLOSION_TRIGGERED, (payload) => {
                        if (!payload || !payload.position) return;
                        if (this.currentMapId === 'firing_range') return;
                        this._applyExplosionToBarrels(
                            payload.position,
                            payload.radius || 8.5,
                            payload.maxDamage || 220,
                            payload.source
                        );
                    })
                );
            }

            if (Events.ENEMY_KILL) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_KILL, (payload) => {
                        if (this.currentMapId === 'firing_range') return;
                        const pos = payload && payload.position;
                        if (!pos) return;
                        if (Math.random() < 0.45) {
                            const dropType = Math.random() < 0.5 ? 'supply' : 'armor_plate';
                            this.spawnPickup(pos.x, pos.z, {
                                type: dropType,
                                ammoRatio: 0.35,
                                plates: 1,
                                healAmount: 20,
                                ttl: 35,
                                hintY: typeof pos.y === 'number' ? pos.y : undefined
                            });
                        }
                    })
                );
            }
        }

        _getGroundHeight(x, z, hintY) {
            if (this.currentMapId === 'firing_range') {
                return 0.0;
            }
            const refY = typeof hintY === 'number' ? hintY : 0.0;
            if (this.buildings && typeof this.buildings.getWalkableSurfaceHeightAt === 'function') {
                const surfY = this.buildings.getWalkableSurfaceHeightAt(x, z, refY);
                if (typeof surfY === 'number' && !Number.isNaN(surfY)) {
                    return surfY;
                }
            }
            if (this.terrain && typeof this.terrain.getSurfaceHeightAt === 'function') {
                return this.terrain.getSurfaceHeightAt(x, refY, z);
            }
            if (this.terrain && typeof this.terrain.getHeightAt === 'function') {
                return this.terrain.getHeightAt(x, z);
            }
            if (this.physics && typeof this.physics.getGroundHeightAt === 'function') {
                return this.physics.getGroundHeightAt(x, z, refY);
            }
            return 0.0;
        }

        /**
         * 檢查目標位置是否與 10_map_buildings.js 實心牆體／核心筒／門洞重疊，確保動線與承重合法性
         */
        _isPlacementClearOfBuildings(x, baseY, z, w, h, d) {
            if (!this.buildings || typeof this.buildings.queryCollidersNear !== 'function') {
                return true;
            }
            const pad = 0.65;
            const radius = Math.max(w, d) * 0.5 + pad + 1.0;
            const near = this.buildings.queryCollidersNear(x, z, radius);
            const minX = x - w * 0.5 - pad;
            const maxX = x + w * 0.5 + pad;
            const minZ = z - d * 0.5 - pad;
            const maxZ = z + d * 0.5 + pad;
            const minY = baseY + 0.12;
            const maxY = baseY + h;

            for (let i = 0; i < near.length; i++) {
                const item = near[i];
                if (!item || !item.blocksMovement) continue;
                const b = item.aabb || item;
                if (maxY <= b.minY + 0.05 || minY >= b.maxY - 0.05) continue;
                if (maxX > b.minX && minX < b.maxX && maxZ > b.minZ && minZ < b.maxZ) {
                    return false;
                }
            }
            return true;
        }

        _createPbrOrFallbackMaterial(THREE, presetKey, fallbackOpts) {
            if (this.textureFactory && typeof this.textureFactory.getMaterial === 'function') {
                const mat = this.textureFactory.getMaterial(presetKey);
                if (mat) return mat;
            }
            const mat = new THREE.MeshStandardMaterial(fallbackOpts);
            this._disposables.push(mat);
            return mat;
        }

        // ====================================================================
        // 5. 保留：經典殘破街道掩體（warzone_ruined_street_legacy）
        // ====================================================================

        _buildStreetCratesAndBarriers() {
            const THREE = global.THREE;
            this.props = [];
            this.spatialGrid.clear();

            const woodMat = new THREE.MeshStandardMaterial({
                color: 0x6c4f35,
                roughness: 0.84,
                metalness: 0.08
            });
            const metalBarrierMat = new THREE.MeshStandardMaterial({
                color: 0x2a2f36,
                roughness: 0.48,
                metalness: 0.82
            });
            this._disposables.push(woodMat, metalBarrierMat);

            for (let i = 0; i < STREET_CRATE_DEFS.length; i++) {
                const def = STREET_CRATE_DEFS[i];
                const groundY = this._getGroundHeight(def.x, def.z, 0);
                const baseY = groundY - 0.04;

                const geo = new THREE.BoxGeometry(def.w, def.h, def.d);
                this._disposables.push(geo);

                const mesh = new THREE.Mesh(geo, def.kind === 'wood' ? woodMat : metalBarrierMat);
                mesh.name = def.id;
                mesh.position.set(def.x, baseY + def.h * 0.5, def.z);
                mesh.rotation.y = def.rotY || 0;
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                this.rootGroup.add(mesh);

                const aabb = computeRotatedAABB(def.x, baseY - 0.06, def.z, def.w, def.h + 0.06, def.d, def.rotY || 0);
                const entry = {
                    id: def.id,
                    kind: def.kind,
                    surfaceType: def.surfaceType,
                    blocksMovement: true,
                    blocksBullets: true,
                    aabb: aabb,
                    mesh: mesh
                };
                this.props.push(entry);
                this.spatialGrid.insert(entry);
            }
        }

        // ====================================================================
        // 6. 保留：室內靶場射擊台與天花板軌道（firing_range）
        // ====================================================================

        _buildShootingBenchesAndRails() {
            const THREE = global.THREE;
            this.props = [];
            this.spatialGrid.clear();

            const rubberTex = createRubberMatTexture(THREE, this._disposables);

            const benchMetalMat = new THREE.MeshStandardMaterial({
                color: 0x2a2f36,
                roughness: 0.45,
                metalness: 0.85
            });

            const rubberMat = new THREE.MeshStandardMaterial({
                color: 0x202327,
                map: rubberTex,
                roughness: 0.88,
                metalness: 0.12
            });

            const railSteelMat = new THREE.MeshStandardMaterial({
                color: 0x505761,
                roughness: 0.35,
                metalness: 0.88
            });

            this._disposables.push(benchMetalMat, rubberMat, railSteelMat);

            const railGeo = new THREE.BoxGeometry(0.14, 0.14, 52.0);
            const hangerGeo = new THREE.BoxGeometry(0.06, 1.55, 0.06);
            this._disposables.push(railGeo, hangerGeo);

            for (let i = 0; i < LANE_X_LIST.length; i++) {
                const lx = LANE_X_LIST[i];
                const groundY = this._getGroundHeight(lx, 7.6, 0);
                const baseY = groundY;

                const benchH = 0.82;
                const benchW = 1.95;
                const benchD = 1.25;
                const benchZ = 7.6;

                const benchGeo = new THREE.BoxGeometry(benchW, benchH, benchD);
                this._disposables.push(benchGeo);
                const benchMesh = new THREE.Mesh(benchGeo, benchMetalMat);
                benchMesh.name = 'shooting_bench_' + i;
                benchMesh.position.set(lx, baseY + benchH * 0.5, benchZ);
                benchMesh.castShadow = true;
                benchMesh.receiveShadow = true;
                this.rootGroup.add(benchMesh);

                const matGeo = new THREE.BoxGeometry(benchW - 0.14, 0.03, benchD - 0.12);
                this._disposables.push(matGeo);
                const matMesh = new THREE.Mesh(matGeo, rubberMat);
                matMesh.name = 'rubber_mat_' + i;
                matMesh.position.set(lx, baseY + benchH + 0.015, benchZ);
                matMesh.receiveShadow = true;
                this.rootGroup.add(matMesh);

                const floorMatGeo = new THREE.BoxGeometry(2.1, 0.02, 2.4);
                this._disposables.push(floorMatGeo);
                const floorMatMesh = new THREE.Mesh(floorMatGeo, rubberMat);
                floorMatMesh.name = 'lane_floor_mat_' + i;
                floorMatMesh.position.set(lx, baseY + 0.01, 9.4);
                floorMatMesh.receiveShadow = true;
                this.rootGroup.add(floorMatMesh);

                const railMesh = new THREE.Mesh(railGeo, railSteelMat);
                railMesh.name = 'overhead_rail_' + i;
                railMesh.position.set(lx, 4.75, -15.0);
                this.rootGroup.add(railMesh);

                for (let t = 0; t < TARGET_Z_LIST.length; t++) {
                    const tz = TARGET_Z_LIST[t];
                    const hangerMesh = new THREE.Mesh(hangerGeo, railSteelMat);
                    hangerMesh.name = 'target_hanger_' + i + '_' + t;
                    hangerMesh.position.set(lx, 3.98, tz);
                    this.rootGroup.add(hangerMesh);
                }

                const entry = {
                    id: 'shooting_bench_' + i,
                    kind: 'bench',
                    surfaceType: 'metal',
                    blocksMovement: true,
                    blocksBullets: false,
                    aabb: {
                        minX: lx - benchW * 0.5,
                        maxX: lx + benchW * 0.5,
                        minY: baseY - 0.05,
                        maxY: baseY + benchH + 0.03,
                        minZ: benchZ - benchD * 0.5,
                        maxZ: benchZ + benchD * 0.5
                    },
                    mesh: benchMesh
                };
                this.props.push(entry);
                this.spatialGrid.insert(entry);
            }
        }

        // ====================================================================
        // 7. 2000 × 2000 七大都市分區與地標戰術掩體工事生成（InstancedMesh 合批）
        // ====================================================================

        _buildUrban2000TacticalPropsAndCovers() {
            const THREE = global.THREE;
            this.props = [];
            this.spawnPoints = [];
            this.spatialGrid.clear();

            this._urbanBarrelQueue = [];
            this._urbanPickupQueue = [];

            const sandbagTex = createSandbagTexture(THREE, this._disposables);
            const materials = {
                concreteBarrier: this._createPbrOrFallbackMaterial(THREE, 'concrete_wall', {
                    color: 0x7c828a,
                    roughness: 0.85,
                    metalness: 0.08
                }),
                sandbag: new THREE.MeshStandardMaterial({
                    color: 0x8f7e60,
                    map: sandbagTex,
                    roughness: 0.92,
                    metalness: 0.04
                }),
                woodCrate: this._createPbrOrFallbackMaterial(THREE, 'wood_crate', {
                    color: 0x6f5136,
                    roughness: 0.82,
                    metalness: 0.08
                }),
                metalCabinet: this._createPbrOrFallbackMaterial(THREE, 'industrial_metal', {
                    color: 0x353c45,
                    roughness: 0.42,
                    metalness: 0.82
                }),
                steelBollard: this._createPbrOrFallbackMaterial(THREE, 'structural_steel', {
                    color: 0x262b32,
                    roughness: 0.36,
                    metalness: 0.88
                }),
                tentCanopy: new THREE.MeshStandardMaterial({
                    color: 0x3f4c3c,
                    roughness: 0.86,
                    metalness: 0.05
                })
            };
            this._disposables.push(materials.sandbag, materials.tentCanopy);

            // 幾何原型（全部嚴格遵循 4.0 單位模數與標準化掩體開孔尺度：蹲姿 1.1m / 全掩護壁 2.2m）
            const geometries = {
                jerseyBarrier: new THREE.BoxGeometry(3.6, 1.1, 0.8),
                cornerPillar: new THREE.BoxGeometry(0.6, 1.15, 0.6),
                sandbagWall: new THREE.BoxGeometry(3.6, 1.05, 0.9),
                tallBlastWall: new THREE.BoxGeometry(4.0, 2.2, 0.6),
                cargoCrate: new THREE.BoxGeometry(1.6, 1.1, 1.6),
                techCabinet: new THREE.BoxGeometry(1.8, 1.5, 0.9),
                bollard: new THREE.CylinderGeometry(0.18, 0.22, 1.05, 10),
                tentPillar: new THREE.BoxGeometry(0.25, 2.6, 0.25),
                tentRoof: new THREE.BoxGeometry(6.4, 0.22, 4.4)
            };
            Object.keys(geometries).forEach((k) => this._disposables.push(geometries[k]));

            const batches = {
                jerseyBarrier: [],
                cornerPillar: [],
                sandbagWall: [],
                tallBlastWall: [],
                cargoCrate: [],
                techCabinet: [],
                bollard: [],
                tentPillar: [],
                tentRoof: []
            };

            const dummy = new THREE.Object3D();
            let seq = 1;

            const placeCover = (batchKey, spec) => {
                const w = spec.w;
                const h = spec.h;
                const d = spec.d;
                const rotY = spec.rotY || 0;
                const x = spec.x;
                const z = spec.z;
                const baseY = spec.baseY !== undefined ? spec.baseY : this._getGroundHeight(x, z, spec.hintY || 0);

                if (!spec.skipCollisionCheck && !this._isPlacementClearOfBuildings(x, baseY, z, w, h, d)) {
                    return false;
                }

                dummy.position.set(x, baseY + h * 0.5, z);
                dummy.rotation.set(0, rotY, 0);
                dummy.scale.set(1, 1, 1);
                dummy.updateMatrix();
                batches[batchKey].push(dummy.matrix.clone());

                const id = spec.id || ('urban_cover_' + (seq++));
                const aabb = computeRotatedAABB(x, baseY - 0.05, z, w, h + 0.05, d, rotY);
                const entry = {
                    id: id,
                    kind: batchKey,
                    surfaceType: spec.surfaceType || 'concrete',
                    blocksMovement: spec.blocksMovement !== false,
                    blocksBullets: spec.blocksBullets !== false,
                    aabb: aabb
                };
                this.props.push(entry);
                this.spatialGrid.insert(entry);
                return true;
            };

            // ----------------------------------------------------------------
            // A. [0] 中央核心地標【蒼穹通訊塔與環形金融中心】（X, Z ∈ [-100, +100]）
            // ----------------------------------------------------------------
            this._populateCoreLandmarkCovers(placeCover);

            // ----------------------------------------------------------------
            // B. [5] 都市高架橋面（X = ±500, Z = ±500, y = 10.8）分流防撞掩體
            // ----------------------------------------------------------------
            this._populateViaductDeckCovers(placeCover);

            // ----------------------------------------------------------------
            // C. [4] 西側地下混凝土隧道網（y = -5.6）掩體工事與地下補給
            // ----------------------------------------------------------------
            this._populateWestTunnelCovers(placeCover);

            // ----------------------------------------------------------------
            // D. 20 × 20 全圖 400 個 100 × 100 區塊按七大都市分區生成
            // ----------------------------------------------------------------
            for (let gz = 0; gz < 20; gz++) {
                for (let gx = 0; gx < 20; gx++) {
                    const district = classifyGridCell(gx, gz);
                    const minX = -BATTLEFIELD_BOUNDS.halfSize + gx * ARCHITECT_CONSTRAINTS.blockSize;
                    const minZ = -BATTLEFIELD_BOUNDS.halfSize + gz * ARCHITECT_CONSTRAINTS.blockSize;
                    const cx = minX + 50.0;
                    const cz = minZ + 50.0;

                    if (district === DISTRICT_TYPES.CORE_LANDMARK) {
                        continue; // 已由 _populateCoreLandmarkCovers 建構
                    }

                    // [6] 最外圈區塊（gx/gz ∈ {0, 19}）：14.4m 防爆隔離牆內側崗哨陣地
                    if (gx === 0 || gx === 19 || gz === 0 || gz === 19) {
                        this._populatePerimeterCheckpoints(gx, gz, cx, cz, placeCover);
                    }

                    if (district === DISTRICT_TYPES.CIVIC_PLAZA) {
                        this._populateCivicPlazaProps(gx, gz, cx, cz, placeCover);
                    } else if (district === DISTRICT_TYPES.FINANCIAL_CBD) {
                        this._populateFinancialCbdProps(gx, gz, cx, cz, placeCover);
                    } else if (district === DISTRICT_TYPES.TECH_TERRACED) {
                        this._populateTechTerracedProps(gx, gz, cx, cz, placeCover);
                    } else if (district === DISTRICT_TYPES.CONTAINER_PORT) {
                        this._populateContainerPortProps(gx, gz, cx, cz, placeCover);
                    } else {
                        this._populateMixedCommercialProps(gx, gz, cx, cz, placeCover);
                    }
                }
            }

            // ----------------------------------------------------------------
            // E. 生成 InstancedMesh 批次（單一 DrawCall 渲染數千組高精度幾何掩體）
            // ----------------------------------------------------------------
            const batchMaterialMap = {
                jerseyBarrier: materials.concreteBarrier,
                cornerPillar: materials.concreteBarrier,
                sandbagWall: materials.sandbag,
                tallBlastWall: materials.concreteBarrier,
                cargoCrate: materials.woodCrate,
                techCabinet: materials.metalCabinet,
                bollard: materials.steelBollard,
                tentPillar: materials.steelBollard,
                tentRoof: materials.tentCanopy
            };

            Object.keys(batches).forEach((key) => {
                const mats = batches[key];
                if (!mats || mats.length === 0) return;
                const imesh = new THREE.InstancedMesh(geometries[key], batchMaterialMap[key], mats.length);
                imesh.name = 'Urban2000Batch_' + key;
                imesh.castShadow = true;
                imesh.receiveShadow = true;
                imesh.frustumCulled = false;

                for (let i = 0; i < mats.length; i++) {
                    imesh.setMatrixAt(i, mats[i]);
                }
                imesh.instanceMatrix.needsUpdate = true;
                this.rootGroup.add(imesh);
            });
        }

        _populateCoreLandmarkCovers(placeCover) {
            // 南側主廣場玩家出生軸線（z = 108）前方與兩側 4.0m 模數戰術防爆掩體
            const southPlazaPositions = [
                { x: -12.0, z: 96.0, rotY: 0 },
                { x: 12.0, z: 96.0, rotY: 0 },
                { x: -20.0, z: 88.0, rotY: Math.PI * 0.25 },
                { x: 20.0, z: 88.0, rotY: -Math.PI * 0.25 },
                { x: 0.0, z: 84.0, rotY: 0 }
            ];
            for (let i = 0; i < southPlazaPositions.length; i++) {
                const p = southPlazaPositions[i];
                placeCover('jerseyBarrier', {
                    x: p.x, z: p.z, w: 3.6, h: 1.1, d: 0.8, rotY: p.rotY, surfaceType: 'concrete'
                });
                if (p.rotY === 0) {
                    placeCover('cornerPillar', {
                        x: p.x - 2.0, z: p.z, w: 0.6, h: 1.15, d: 0.6, surfaceType: 'concrete'
                    });
                    placeCover('cornerPillar', {
                        x: p.x + 2.0, z: p.z, w: 0.6, h: 1.15, d: 0.6, surfaceType: 'concrete'
                    });
                }
            }

            // 下沉式八角形中庭（半徑 44m 環線）8 方位對稱沙包工事與戰術補給點
            for (let k = 0; k < 8; k++) {
                const ang = (k / 8) * Math.PI * 2;
                const r = 44.0;
                const x = snapToModule(Math.cos(ang) * r, 4.0);
                const z = snapToModule(Math.sin(ang) * r, 4.0);
                const baseY = this._getGroundHeight(x, z, -1.5);
                placeCover('sandbagWall', {
                    x: x, z: z, baseY: baseY, w: 3.6, h: 1.05, d: 0.9, rotY: -ang + Math.PI * 0.5, surfaceType: 'dirt'
                });
                if (k % 2 === 0) {
                    this._urbanPickupQueue.push({
                        x: x + Math.cos(ang) * 1.8,
                        z: z + Math.sin(ang) * 1.8,
                        hintY: baseY,
                        type: k === 0 ? 'supply' : (k === 4 ? 'medkit' : 'armor_plate')
                    });
                } else {
                    this._urbanBarrelQueue.push({
                        x: x - Math.sin(ang) * 2.4,
                        z: z + Math.cos(ang) * 2.4,
                        hintY: baseY
                    });
                }
                this.spawnPoints.push({ x: x, y: baseY, z: z, sector: 'core_skyline_landmark' });
            }
        }

        _populateViaductDeckCovers(placeCover) {
            const axes = [-500.0, 500.0];
            const deckY = ARCHITECT_CONSTRAINTS.viaductHeight; // 10.8

            // 沿 X = ±500 高架橋面配置不阻擋雙向車道的中央分流掩體與高爆油桶
            for (let a = 0; a < axes.length; a++) {
                const vx = axes[a];
                for (let z = -880; z <= 880; z += 96) {
                    if (Math.abs(Math.abs(z) - 500) < 40) continue; // 避開高架立交十字路口
                    placeCover('jerseyBarrier', {
                        x: vx - 4.0, z: z, baseY: deckY, w: 3.6, h: 1.1, d: 0.8, rotY: 0,
                        surfaceType: 'concrete', skipCollisionCheck: true
                    });
                    placeCover('jerseyBarrier', {
                        x: vx + 4.0, z: z + 32.0, baseY: deckY, w: 3.6, h: 1.1, d: 0.8, rotY: 0,
                        surfaceType: 'concrete', skipCollisionCheck: true
                    });
                    if (Math.abs(z) % 192 === 0) {
                        this._urbanBarrelQueue.push({ x: vx + 5.6, z: z + 16.0, hintY: deckY });
                        this._urbanPickupQueue.push({ x: vx - 5.6, z: z - 16.0, hintY: deckY, type: 'ammo' });
                        this.spawnPoints.push({ x: vx, y: deckY, z: z + 8.0, sector: 'urban_viaduct_corridor' });
                    }
                }
            }

            // 沿 Z = ±500 高架橋面配置戰術掩體
            for (let a = 0; a < axes.length; a++) {
                const vz = axes[a];
                for (let x = -880; x <= 880; x += 96) {
                    if (Math.abs(Math.abs(x) - 500) < 40) continue;
                    placeCover('jerseyBarrier', {
                        x: x, z: vz - 4.0, baseY: deckY, w: 3.6, h: 1.1, d: 0.8, rotY: Math.PI * 0.5,
                        surfaceType: 'concrete', skipCollisionCheck: true
                    });
                    if (Math.abs(x) % 192 === 0) {
                        this.spawnPoints.push({ x: x + 8.0, y: deckY, z: vz + 2.0, sector: 'urban_viaduct_corridor' });
                    }
                }
            }
        }

        _populateWestTunnelCovers(placeCover) {
            const floorY = WEST_TUNNEL_LAYOUT.floorY; // -5.6
            const zLines = WEST_TUNNEL_LAYOUT.transverseZ;

            for (let i = 0; i < zLines.length; i++) {
                const tz = zLines[i];
                for (let tx = -940; tx <= -760; tx += 60) {
                    const side = ((tx / 60 + i) % 2 === 0) ? 1 : -1;
                    placeCover('sandbagWall', {
                        x: tx, z: tz + side * 2.4, baseY: floorY, w: 3.6, h: 1.05, d: 0.9,
                        rotY: Math.PI * 0.5, surfaceType: 'dirt', skipCollisionCheck: true
                    });
                    if (tx === -880 || tx === -820) {
                        this._urbanBarrelQueue.push({ x: tx + 4.0, z: tz - side * 2.6, hintY: floorY });
                        this._urbanPickupQueue.push({
                            x: tx - 4.0, z: tz + side * 2.2, hintY: floorY,
                            type: i === 1 ? 'supply' : 'medkit'
                        });
                    }
                    this.spawnPoints.push({ x: tx + 8.0, y: floorY, z: tz, sector: 'west_underground_tunnel' });
                }
            }

            // 南北主幹地下隧道（X = -850）
            for (let sz = -420; sz <= 420; sz += 84) {
                if (Math.abs(sz) < 24 || Math.abs(Math.abs(sz) - 450) < 24) continue;
                placeCover('jerseyBarrier', {
                    x: WEST_TUNNEL_LAYOUT.spineX + 2.4, z: sz, baseY: floorY, w: 3.6, h: 1.1, d: 0.8,
                    rotY: 0, surfaceType: 'concrete', skipCollisionCheck: true
                });
                this.spawnPoints.push({ x: WEST_TUNNEL_LAYOUT.spineX - 1.5, y: floorY, z: sz + 6.0, sector: 'west_underground_tunnel' });
            }
        }

        _populatePerimeterCheckpoints(gx, gz, cx, cz, placeCover) {
            // 外圍 14.4m 防爆隔離牆內側 12m 處配置重型防爆掩體與補給哨所
            let px = cx;
            let pz = cz;
            let rotY = 0;
            if (gx === 0) { px = -972.0; rotY = Math.PI * 0.5; }
            else if (gx === 19) { px = 972.0; rotY = Math.PI * 0.5; }
            else if (gz === 0) { pz = -972.0; rotY = 0; }
            else if (gz === 19) { pz = 972.0; rotY = 0; }

            placeCover('tallBlastWall', {
                x: px, z: pz, w: 4.0, h: 2.2, d: 0.6, rotY: rotY, surfaceType: 'concrete'
            });
            placeCover('sandbagWall', {
                x: px + (rotY === 0 ? 4.0 : 0),
                z: pz + (rotY === 0 ? 0 : 4.0),
                w: 3.6, h: 1.05, d: 0.9, rotY: rotY, surfaceType: 'dirt'
            });
            if ((gx + gz) % 4 === 0) {
                this._urbanPickupQueue.push({ x: px, z: pz + (rotY === 0 ? 2.4 : 0), type: 'supply' });
            }
        }

        _populateCivicPlazaProps(gx, gz, cx, cz, placeCover) {
            // 6. 市政中心廣場：八角乾涸噴水池外環沙包工事 + 野戰醫療帳篷（四隅立柱落地承重）+ 軍事路障
            const ringOffsets = [
                { dx: -16.0, dz: 0.0, rotY: Math.PI * 0.5 },
                { dx: 16.0, dz: 0.0, rotY: Math.PI * 0.5 },
                { dx: 0.0, dz: -16.0, rotY: 0 },
                { dx: 0.0, dz: 16.0, rotY: 0 }
            ];
            for (let i = 0; i < ringOffsets.length; i++) {
                const o = ringOffsets[i];
                placeCover('sandbagWall', {
                    x: cx + o.dx, z: cz + o.dz, w: 3.6, h: 1.05, d: 0.9, rotY: o.rotY, surfaceType: 'dirt'
                });
            }

            // 廣場東北角野戰醫療帳篷（嚴格遵守承重合法性：四隅立柱落地支撐頂棚，絕不懸空）
            const tentX = cx + 24.0;
            const tentZ = cz - 24.0;
            const groundY = this._getGroundHeight(tentX, tentZ, 0);
            if (this._isPlacementClearOfBuildings(tentX, groundY, tentZ, 6.4, 2.8, 4.4)) {
                const pillarOffsets = [
                    [-3.0, -2.0], [3.0, -2.0], [-3.0, 2.0], [3.0, 2.0]
                ];
                for (let p = 0; p < pillarOffsets.length; p++) {
                    placeCover('tentPillar', {
                        x: tentX + pillarOffsets[p][0],
                        z: tentZ + pillarOffsets[p][1],
                        baseY: groundY,
                        w: 0.25, h: 2.6, d: 0.25,
                        surfaceType: 'metal',
                        skipCollisionCheck: true
                    });
                }
                placeCover('tentRoof', {
                    x: tentX,
                    z: tentZ,
                    baseY: groundY + 2.6,
                    w: 6.4, h: 0.22, d: 4.4,
                    surfaceType: 'wood',
                    blocksMovement: false,
                    skipCollisionCheck: true
                });
                this._urbanPickupQueue.push({ x: tentX, z: tentZ, hintY: groundY, type: 'medkit' });
            }

            // 廣場西南角標準軍事路障與高爆油桶
            placeCover('jerseyBarrier', {
                x: cx - 24.0, z: cz + 24.0, w: 3.6, h: 1.1, d: 0.8, rotY: Math.PI * 0.25, surfaceType: 'concrete'
            });
            this._urbanBarrelQueue.push({ x: cx - 20.0, z: cz + 28.0, hintY: 0 });
            this.spawnPoints.push({ x: cx + 12.0, y: groundY, z: cz + 12.0, sector: 'civic_center_plaza' });
        }

        _populateFinancialCbdProps(gx, gz, cx, cz, placeCover) {
            // 1. 摩天商業金融區：4.0m 人行道重型鋼製反恐石墩（Bollards）與建築外圍花崗岩防爆護欄
            const seed = hash2D(gx, gz, 101);
            const cornerX = cx + (seed > 0.5 ? 36.0 : -36.0);
            const cornerZ = cz + (hash2D(gx, gz, 102) > 0.5 ? 36.0 : -36.0);

            for (let b = -1; b <= 1; b++) {
                placeCover('bollard', {
                    x: cornerX + b * 2.0, z: cornerZ, w: 0.44, h: 1.05, d: 0.44, surfaceType: 'metal'
                });
            }

            placeCover('jerseyBarrier', {
                x: cx + (seed > 0.5 ? -36.0 : 36.0),
                z: cz,
                w: 3.6, h: 1.1, d: 0.8,
                rotY: Math.PI * 0.5,
                surfaceType: 'concrete'
            });

            if ((gx + gz) % 3 === 0) {
                this._urbanPickupQueue.push({ x: cornerX, z: cornerZ + (cornerZ > cz ? -3.0 : 3.0), type: 'armor_plate' });
            }
            if ((gx * 3 + gz) % 4 === 0) {
                this._urbanBarrelQueue.push({ x: cx - 36.0, z: cz + 20.0 });
            }
            if ((gx + gz) % 2 === 0) {
                const gy = this._getGroundHeight(cx + 38.0, cz - 24.0, 0);
                this.spawnPoints.push({ x: cx + 38.0, y: gy, z: cz - 24.0, sector: 'skyscraper_financial_cbd' });
            }
        }

        _populateTechTerracedProps(gx, gz, cx, cz, placeCover) {
            // 3. 現代科技園區與退台式公寓：中央下沉中庭幾何防爆牆、機櫃掩體與三層露台（y = 10.8）掩體
            placeCover('techCabinet', {
                x: cx - 12.0, z: cz, w: 1.8, h: 1.5, d: 0.9, rotY: Math.PI * 0.5, surfaceType: 'metal'
            });
            placeCover('techCabinet', {
                x: cx + 12.0, z: cz, w: 1.8, h: 1.5, d: 0.9, rotY: Math.PI * 0.5, surfaceType: 'metal'
            });
            placeCover('jerseyBarrier', {
                x: cx, z: cz + 16.0, w: 3.6, h: 1.1, d: 0.8, rotY: 0, surfaceType: 'concrete'
            });

            if ((gx + gz) % 3 === 0) {
                this._urbanPickupQueue.push({ x: cx, z: cz - 14.0, type: 'supply' });
            }
            if ((gx + gz) % 2 === 1) {
                const gy = this._getGroundHeight(cx + 28.0, cz + 28.0, 0);
                this.spawnPoints.push({ x: cx + 28.0, y: gy, z: cz + 28.0, sector: 'modern_tech_terraced_park' });
            }
        }

        _populateContainerPortProps(gx, gz, cx, cz, placeCover) {
            // 4. 臨海自動化貨櫃港口與工業倉儲區：貨櫃通道旁工業木箱陣列、危化品紅油桶與碼頭系船柱
            const r1 = hash2D(gx, gz, 401);
            const r2 = hash2D(gx, gz, 402);
            const px = snapToModule(cx + (r1 - 0.5) * 48.0, 4.0);
            const pz = snapToModule(cz + (r2 - 0.5) * 48.0, 4.0);

            placeCover('cargoCrate', {
                x: px, z: pz, w: 1.6, h: 1.1, d: 1.6, rotY: 0, surfaceType: 'wood'
            });
            placeCover('cargoCrate', {
                x: px + 2.0, z: pz, w: 1.6, h: 1.1, d: 1.6, rotY: 0.15, surfaceType: 'wood'
            });

            if (r1 > 0.35) {
                this._urbanBarrelQueue.push({ x: px - 2.4, z: pz + 2.0 });
            }
            if ((gx + gz) % 3 === 0) {
                this._urbanPickupQueue.push({ x: px + 2.0, z: pz - 2.4, type: 'armor_plate' });
            }
            if ((gx + gz) % 2 === 0) {
                const gy = this._getGroundHeight(cx - 32.0, cz + 32.0, 0);
                this.spawnPoints.push({ x: cx - 32.0, y: gy, z: cz + 32.0, sector: 'coastal_container_port' });
            }
        }

        _populateMixedCommercialProps(gx, gz, cx, cz, placeCover) {
            // 2. 高密度商住混合區：十字形 8m 柏油內巷交匯處戰術沙包工事、木箱堆疊與油桶
            const r1 = hash2D(gx, gz, 201);
            const r2 = hash2D(gx, gz, 202);
            const laneOffset = r1 > 0.5 ? 2.4 : -2.4;

            placeCover('sandbagWall', {
                x: cx + laneOffset,
                z: cz + (r2 > 0.5 ? 16.0 : -16.0),
                w: 3.6, h: 1.05, d: 0.9,
                rotY: 0,
                surfaceType: 'dirt'
            });

            placeCover('cargoCrate', {
                x: cx + (r2 > 0.5 ? 16.0 : -16.0),
                z: cz - laneOffset,
                w: 1.6, h: 1.1, d: 1.6,
                rotY: 0,
                surfaceType: 'wood'
            });

            if (r1 > 0.48) {
                this._urbanBarrelQueue.push({
                    x: cx - laneOffset,
                    z: cz + (r2 > 0.5 ? -18.0 : 18.0)
                });
            }
            if ((gx + gz) % 4 === 0) {
                this._urbanPickupQueue.push({
                    x: cx,
                    z: cz,
                    type: (gx % 2 === 0) ? 'supply' : 'medkit'
                });
            }
            if ((gx + gz) % 2 === 0) {
                const gy = this._getGroundHeight(cx + 2.0, cz + 24.0, 0);
                this.spawnPoints.push({ x: cx + 2.0, y: gy, z: cz + 24.0, sector: 'high_density_mixed_use' });
            }
        }

        // ====================================================================
        // 8. 物理碰撞註冊與查詢介面
        // ====================================================================

        _registerStaticColliders() {
            if (!this.physics || typeof this.physics.addBoxCollider !== 'function') {
                return;
            }

            if (typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredStaticColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredStaticColliderIds[i]);
                }
            }
            this.registeredStaticColliderIds = [];

            for (let i = 0; i < this.props.length; i++) {
                const p = this.props[i];
                if (p.blocksMovement === false) continue;
                const colId = 'prop_' + p.id;
                this.physics.addBoxCollider({
                    id: colId,
                    minX: p.aabb.minX,
                    maxX: p.aabb.maxX,
                    minY: p.aabb.minY,
                    maxY: p.aabb.maxY,
                    minZ: p.aabb.minZ,
                    maxZ: p.aabb.maxZ,
                    surfaceType: p.surfaceType,
                    blocksMovement: true,
                    blocksBullets: Boolean(p.blocksBullets),
                    isDynamic: false
                });
                this.registeredStaticColliderIds.push(colId);
            }
        }

        queryCollidersNear(x, z, radius) {
            const r = typeof radius === 'number' && radius > 0 ? radius : 14.0;
            return this.spatialGrid.queryAABB(x - r, z - r, x + r, z + r);
        }

        getColliders() {
            return this.props;
        }

        getObstacles() {
            return this.props;
        }

        getCovers() {
            return this.props;
        }

        raycast(origin, direction, maxDistance) {
            if (!origin || !direction) return null;
            const hit = this.spatialGrid.raycast(origin, direction, maxDistance);
            if (!hit) return null;
            return {
                hit: true,
                distance: hit.distance,
                point: hit.point,
                surfaceType: (hit.collider && hit.collider.surfaceType) || 'concrete',
                collider: hit.collider
            };
        }

        getEnemySpawnCandidates() {
            return this.spawnPoints.slice();
        }

        getRandomSpawnPoints(count, playerPos) {
            const pool = this.spawnPoints.slice();
            for (let i = pool.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                const tmp = pool[i];
                pool[i] = pool[j];
                pool[j] = tmp;
            }
            if (!playerPos || typeof playerPos.x !== 'number') {
                return pool.slice(0, count || pool.length);
            }
            const filtered = pool.filter((pt) => Math.hypot(pt.x - playerPos.x, pt.z - playerPos.z) >= 34.0);
            return filtered.slice(0, count || filtered.length);
        }

        // ====================================================================
        // 9. 高爆油桶與靶場標靶生成（完整保留靶場打靶與殘破街道油桶）
        // ====================================================================

        spawnBarrels() {
            const THREE = global.THREE;
            if (!THREE || !this.rootGroup) return;

            for (let i = 0; i < this.barrels.length; i++) {
                const b = this.barrels[i];
                if (b.group && b.group.parent) {
                    b.group.parent.remove(b.group);
                }
                if (this.physics && b.colliderId && typeof this.physics.removeColliderById === 'function') {
                    this.physics.removeColliderById(b.colliderId);
                }
            }
            this.barrels = [];

            if (this.currentMapId === 'firing_range') {
                this._spawnRangeTargets(THREE);
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this._spawnExplosiveBarrelList(THREE, STREET_BARREL_DEFS);
            } else {
                const queue = Array.isArray(this._urbanBarrelQueue) ? this._urbanBarrelQueue : [];
                const defs = queue.map((item, idx) => ({
                    id: 'urban_barrel_' + (idx + 1),
                    x: item.x,
                    z: item.z,
                    hintY: item.hintY,
                    hp: 35,
                    radius: 8.5,
                    maxDamage: 220
                }));
                this._spawnExplosiveBarrelList(THREE, defs);
            }

            this._updateWorldCounters();
        }

        _spawnExplosiveBarrelList(THREE, barrelDefs) {
            const barrelMat = new THREE.MeshStandardMaterial({
                color: 0xb82929,
                roughness: 0.42,
                metalness: 0.65
            });
            const capMat = new THREE.MeshStandardMaterial({
                color: 0x22262b,
                roughness: 0.35,
                metalness: 0.85
            });
            this._disposables.push(barrelMat, capMat);

            const cylGeo = new THREE.CylinderGeometry(BARREL_RADIUS, BARREL_RADIUS, BARREL_HEIGHT, 16);
            const rimGeo = new THREE.TorusGeometry(BARREL_RADIUS * 0.98, 0.035, 8, 18);
            rimGeo.rotateX(Math.PI * 0.5);
            this._disposables.push(cylGeo, rimGeo);

            for (let i = 0; i < barrelDefs.length; i++) {
                const def = barrelDefs[i];
                const groundY = this._getGroundHeight(def.x, def.z, def.hintY || 0);
                const baseY = groundY - 0.03;

                if (this.currentMapId !== 'warzone_ruined_street_legacy' && def.hintY === undefined) {
                    if (!this._isPlacementClearOfBuildings(def.x, baseY, def.z, BARREL_RADIUS * 2, BARREL_HEIGHT, BARREL_RADIUS * 2)) {
                        continue;
                    }
                }

                const group = new THREE.Group();
                group.name = def.id;
                group.position.set(def.x, baseY, def.z);

                const cylMesh = new THREE.Mesh(cylGeo, barrelMat);
                cylMesh.position.set(0, BARREL_HEIGHT * 0.5, 0);
                cylMesh.castShadow = true;
                cylMesh.receiveShadow = true;
                group.add(cylMesh);

                const topRim = new THREE.Mesh(rimGeo, capMat);
                topRim.position.set(0, BARREL_HEIGHT - 0.06, 0);
                group.add(topRim);

                const botRim = new THREE.Mesh(rimGeo, capMat);
                botRim.position.set(0, 0.08, 0);
                group.add(botRim);

                this.rootGroup.add(group);

                const colliderId = 'barrel_col_' + def.id;
                if (this.physics && typeof this.physics.addBoxCollider === 'function') {
                    this.physics.addBoxCollider({
                        id: colliderId,
                        minX: def.x - BARREL_RADIUS,
                        maxX: def.x + BARREL_RADIUS,
                        minY: baseY,
                        maxY: baseY + BARREL_HEIGHT,
                        minZ: def.z - BARREL_RADIUS,
                        maxZ: def.z + BARREL_RADIUS,
                        surfaceType: 'metal',
                        blocksMovement: true,
                        blocksBullets: false,
                        isDynamic: true,
                        userData: { barrelId: def.id }
                    });
                }

                this.barrels.push({
                    id: def.id,
                    kind: 'explosive_barrel',
                    hp: def.hp,
                    maxHp: def.hp,
                    radius: def.radius,
                    maxDamage: def.maxDamage,
                    hitRadius: 0.65,
                    exploded: false,
                    position: { x: def.x, y: baseY + BARREL_HEIGHT * 0.5, z: def.z },
                    colliderId: colliderId,
                    group: group
                });
            }
        }

        _spawnRangeTargets(THREE) {
            const paperTex = createPaperTargetTexture(THREE, this._disposables);
            const paperMat = new THREE.MeshStandardMaterial({
                map: paperTex,
                roughness: 0.85,
                metalness: 0.02,
                side: THREE.DoubleSide
            });
            const steelTargetMat = new THREE.MeshStandardMaterial({
                color: 0x16191d,
                roughness: 0.34,
                metalness: 0.9
            });
            const frameMat = new THREE.MeshStandardMaterial({
                color: 0x3b4048,
                roughness: 0.5,
                metalness: 0.8
            });
            this._disposables.push(paperMat, steelTargetMat, frameMat);

            const paperGeo = new THREE.BoxGeometry(0.68, 1.32, 0.03);
            const steelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.06, 20);
            steelGeo.rotateX(Math.PI * 0.5);
            const frameGeo = new THREE.BoxGeometry(0.74, 0.05, 0.06);
            this._disposables.push(paperGeo, steelGeo, frameGeo);

            let seq = 0;
            for (let i = 0; i < LANE_X_LIST.length; i++) {
                const lx = LANE_X_LIST[i];
                for (let t = 0; t < TARGET_Z_LIST.length; t++) {
                    const tz = TARGET_Z_LIST[t];
                    const groundY = this._getGroundHeight(lx, tz, 0);
                    const isSteel = t === TARGET_Z_LIST.length - 1;
                    const centerY = isSteel ? groundY + 1.55 : groundY + 2.45;
                    const id = 'range_target_' + (seq++);

                    const group = new THREE.Group();
                    group.name = id;
                    group.position.set(lx, centerY, tz);

                    if (isSteel) {
                        const steelMesh = new THREE.Mesh(steelGeo, steelTargetMat);
                        steelMesh.castShadow = true;
                        steelMesh.receiveShadow = true;
                        group.add(steelMesh);
                    } else {
                        const paperMesh = new THREE.Mesh(paperGeo, paperMat);
                        paperMesh.castShadow = true;
                        paperMesh.receiveShadow = true;
                        group.add(paperMesh);

                        const topBar = new THREE.Mesh(frameGeo, frameMat);
                        topBar.position.set(0, 0.68, 0);
                        group.add(topBar);
                    }

                    this.rootGroup.add(group);

                    const hitR = isSteel ? 0.42 : 0.52;
                    this.barrels.push({
                        id: id,
                        kind: isSteel ? 'steel_target' : 'paper_target',
                        hp: 999999,
                        maxHp: 999999,
                        radius: 4.0,
                        maxDamage: 0,
                        hitRadius: hitR,
                        exploded: false,
                        position: { x: lx, y: centerY, z: tz },
                        colliderId: '',
                        group: group
                    });
                }
            }
        }

        getBarrels() {
            return this.barrels;
        }

        getExplosives() {
            return this.barrels;
        }

        getActiveExplosives() {
            const list = [];
            for (let i = 0; i < this.barrels.length; i++) {
                if (!this.barrels[i].exploded) {
                    list.push(this.barrels[i]);
                }
            }
            return list;
        }

        damageBarrel(barrelOrId, damageAmount) {
            const barrel = typeof barrelOrId === 'string'
                ? this.barrels.find((item) => item.id === barrelOrId)
                : barrelOrId;

            if (!barrel || barrel.exploded) {
                return false;
            }

            if (this.currentMapId === 'firing_range') {
                if (barrel.group) {
                    const tiltDir = (damageAmount || 10) > 0 ? 1 : -1;
                    barrel.group.rotation.x = tiltDir * 0.24;
                    barrel.group.rotation.z = (Math.random() - 0.5) * 0.12;
                }
                return false;
            }

            const dmg = typeof damageAmount === 'number' && damageAmount > 0 ? damageAmount : 25;
            barrel.hp -= dmg;

            if (barrel.group) {
                barrel.group.rotation.z = (Math.random() - 0.5) * 0.14;
                barrel.group.rotation.x = (Math.random() - 0.5) * 0.14;
            }

            if (barrel.hp <= 0) {
                this.detonateBarrel(barrel);
                return true;
            }
            return false;
        }

        detonateBarrel(barrelOrId) {
            if (this.currentMapId === 'firing_range') return;

            const barrel = typeof barrelOrId === 'string'
                ? this.barrels.find((item) => item.id === barrelOrId)
                : barrelOrId;

            if (!barrel || barrel.exploded) return;

            barrel.exploded = true;
            barrel.hp = 0;

            if (barrel.group && barrel.group.parent) {
                barrel.group.parent.remove(barrel.group);
            }

            if (this.physics && barrel.colliderId && typeof this.physics.removeColliderById === 'function') {
                this.physics.removeColliderById(barrel.colliderId);
            }

            const boomPos = {
                x: barrel.position.x,
                y: barrel.position.y + 0.2,
                z: barrel.position.z
            };

            this._updateWorldCounters();

            if (EventBus) {
                if (Events.BARREL_DETONATED) {
                    EventBus.emit(Events.BARREL_DETONATED, {
                        barrelId: barrel.id,
                        position: boomPos,
                        radius: barrel.radius,
                        maxDamage: barrel.maxDamage
                    });
                }

                if (this.physics && typeof this.physics.emitExplosion === 'function') {
                    this.physics.emitExplosion({
                        position: boomPos,
                        radius: barrel.radius,
                        maxDamage: barrel.maxDamage,
                        shakeRadius: 32,
                        source: 'barrel'
                    });
                } else if (Events.EXPLOSION_TRIGGERED) {
                    EventBus.emit(Events.EXPLOSION_TRIGGERED, {
                        position: boomPos,
                        radius: barrel.radius,
                        maxDamage: barrel.maxDamage,
                        shakeRadius: 32,
                        source: 'barrel'
                    });
                }
            }
        }

        _applyExplosionToBarrels(origin, radius, maxDamage, sourceTag) {
            for (let i = 0; i < this.barrels.length; i++) {
                const b = this.barrels[i];
                if (b.exploded || b.kind !== 'explosive_barrel') continue;
                const dx = b.position.x - origin.x;
                const dy = b.position.y - origin.y;
                const dz = b.position.z - origin.z;
                const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

                if (dist < 0.2 && sourceTag === 'barrel') continue;

                if (dist < radius) {
                    const falloff = 1 - dist / radius;
                    const splashDamage = (maxDamage || 200) * (0.35 + 0.65 * falloff);
                    this.damageBarrel(b, splashDamage);
                }
            }
        }

        // ====================================================================
        // 10. 戰術補給箱系統（彈藥 / 護甲板 / 醫療包）
        // ====================================================================

        spawnInitialPickups() {
            this.clearPickups();
            if (this.currentMapId === 'firing_range') return;

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                for (let i = 0; i < STREET_PICKUP_DEFS.length; i++) {
                    const def = STREET_PICKUP_DEFS[i];
                    this.spawnPickup(def.x, def.z, {
                        id: def.id,
                        type: def.type,
                        ammoRatio: def.ammoRatio,
                        plates: def.plates,
                        healAmount: def.healAmount,
                        ttl: 999999
                    });
                }
                return;
            }

            const queue = Array.isArray(this._urbanPickupQueue) ? this._urbanPickupQueue : [];
            for (let i = 0; i < queue.length; i++) {
                const item = queue[i];
                const pType = item.type === 'ammo' ? 'supply' : (item.type || 'supply');
                this.spawnPickup(item.x, item.z, {
                    id: 'urban_pickup_' + (i + 1),
                    type: pType,
                    ammoRatio: pType === 'supply' ? 0.5 : 0.25,
                    plates: pType === 'armor_plate' ? 2 : 1,
                    healAmount: pType === 'medkit' ? 45 : 20,
                    ttl: 999999,
                    hintY: item.hintY
                });
            }
        }

        spawnPickup(x, z, opts) {
            const THREE = global.THREE;
            if (!THREE || !this.rootGroup) return null;

            const spec = opts || {};
            const groundY = this._getGroundHeight(x, z, spec.hintY || 0);
            const posY = groundY + 0.24;

            const colorHex = spec.type === 'armor_plate'
                ? 0x29b6f6
                : (spec.type === 'medkit' ? 0x66bb6a : 0xffb74d);

            const geo = new THREE.BoxGeometry(0.46, 0.24, 0.36);
            const mat = new THREE.MeshStandardMaterial({
                color: colorHex,
                emissive: colorHex,
                emissiveIntensity: 0.22,
                roughness: 0.4,
                metalness: 0.35
            });
            this._disposables.push(geo, mat);

            const mesh = new THREE.Mesh(geo, mat);
            mesh.name = spec.id || ('pickup_' + (this._nextPickupSeq++));
            mesh.position.set(x, posY, z);
            mesh.castShadow = true;
            this.rootGroup.add(mesh);

            const pickup = {
                id: mesh.name,
                type: spec.type || 'supply',
                position: { x: x, y: posY, z: z },
                baseY: posY,
                ammoRatio: typeof spec.ammoRatio === 'number' ? spec.ammoRatio : 0.4,
                plates: typeof spec.plates === 'number' ? spec.plates : 1,
                healAmount: typeof spec.healAmount === 'number' ? spec.healAmount : 25,
                ttl: typeof spec.ttl === 'number' ? spec.ttl : 40,
                age: 0,
                collected: false,
                mesh: mesh
            };

            this.pickups.push(pickup);
            this._updateWorldCounters();
            return pickup;
        }

        update(deltaTime, playerPosition) {
            const dt = Math.min(0.1, Math.max(0.0001, deltaTime || 0.016));

            if (this.currentMapId === 'firing_range') {
                for (let i = 0; i < this.barrels.length; i++) {
                    const grp = this.barrels[i] && this.barrels[i].group;
                    if (!grp) continue;
                    const decay = Math.exp(-9.0 * dt);
                    grp.rotation.x *= decay;
                    grp.rotation.z *= decay;
                }
                return;
            }

            let changed = false;
            for (let i = this.pickups.length - 1; i >= 0; i--) {
                const p = this.pickups[i];
                if (p.collected) {
                    this.pickups.splice(i, 1);
                    changed = true;
                    continue;
                }

                p.age += dt;
                if (p.age >= p.ttl) {
                    if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
                    this.pickups.splice(i, 1);
                    changed = true;
                    continue;
                }

                if (p.mesh) {
                    p.mesh.rotation.y += 1.8 * dt;
                    p.mesh.position.y = p.baseY + Math.sin(p.age * 3.2) * 0.06;
                }

                if (playerPosition) {
                    const dx = playerPosition.x - p.position.x;
                    const dy = Math.abs((playerPosition.y || 0) - (p.position.y - 0.24));
                    const dz = playerPosition.z - p.position.z;
                    if (dx * dx + dz * dz <= PICKUP_COLLECT_RADIUS * PICKUP_COLLECT_RADIUS && dy <= 1.8) {
                        p.collected = true;
                        if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
                        this.pickups.splice(i, 1);
                        changed = true;

                        if (EventBus && Events.PICKUP_COLLECTED) {
                            EventBus.emit(Events.PICKUP_COLLECTED, {
                                id: p.id,
                                type: p.type,
                                ammoRatio: p.ammoRatio,
                                plates: p.plates,
                                healAmount: p.healAmount,
                                position: { x: p.position.x, y: p.position.y, z: p.position.z }
                            });
                        }
                    }
                }
            }

            if (changed) {
                this._updateWorldCounters();
            }
        }

        _updateWorldCounters() {
            if (!GameState || !GameState.raw || !GameState.raw.world) return;
            let activeCount = 0;
            for (let i = 0; i < this.barrels.length; i++) {
                if (!this.barrels[i].exploded) activeCount++;
            }
            GameState.raw.world.activeBarrels = activeCount;
            GameState.raw.world.activePickups = this.pickups.length;
        }

        clearPickups() {
            for (let i = 0; i < this.pickups.length; i++) {
                const p = this.pickups[i];
                if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
            }
            this.pickups = [];
            this._updateWorldCounters();
        }

        clear() {
            this.clearPickups();

            for (let i = 0; i < this.barrels.length; i++) {
                const b = this.barrels[i];
                if (this.physics && b.colliderId && typeof this.physics.removeColliderById === 'function') {
                    this.physics.removeColliderById(b.colliderId);
                }
            }
            this.barrels = [];

            if (this.physics && typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredStaticColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredStaticColliderIds[i]);
                }
            }
            this.registeredStaticColliderIds = [];

            for (let i = 0; i < this._disposables.length; i++) {
                const d = this._disposables[i];
                if (d && typeof d.dispose === 'function') d.dispose();
            }
            this._disposables = [];

            if (this.rootGroup && this.scene) {
                this.scene.remove(this.rootGroup);
            }
            this.rootGroup = null;
            this.props = [];
            this.spawnPoints = [];
            this.spatialGrid.clear();
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') this._unsubscribers[i]();
            }
            this._unsubscribers = [];
            this.clear();
            this.initialized = false;
        }
    }

    // ========================================================================
    // 11. 實例化與模組註冊匯出
    // ========================================================================

    const mapPropsCoversInstance = new MapPropsCovers();

    const moduleExport = {
        MapPropsCoversClass: MapPropsCovers,
        SpatialCoverGrid: SpatialCoverGrid,
        instance: mapPropsCoversInstance,
        ARCHITECT_CONSTRAINTS: ARCHITECT_CONSTRAINTS,
        BATTLEFIELD_BOUNDS: BATTLEFIELD_BOUNDS,
        DISTRICT_TYPES: DISTRICT_TYPES,
        WEST_TUNNEL_LAYOUT: WEST_TUNNEL_LAYOUT,
        LANE_X_LIST: LANE_X_LIST,
        TARGET_Z_LIST: TARGET_Z_LIST,
        STREET_CRATE_DEFS: STREET_CRATE_DEFS,
        STREET_BARREL_DEFS: STREET_BARREL_DEFS,
        STREET_PICKUP_DEFS: STREET_PICKUP_DEFS
    };

    TacticalWarfare.MapPropsCovers = mapPropsCoversInstance;
    TacticalWarfare.MapPropsCovers.ARCHITECT_CONSTRAINTS = ARCHITECT_CONSTRAINTS;
    TacticalWarfare.MapPropsCovers.BATTLEFIELD_BOUNDS = BATTLEFIELD_BOUNDS;
    TacticalWarfare.MapPropsCovers.DISTRICT_TYPES = DISTRICT_TYPES;
    TacticalWarfare.registerModule('11_map_props_covers', moduleExport);
})(window);
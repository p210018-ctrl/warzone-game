/**
 * ============================================================================
 * 11_map_props_covers.js
 * 五大戰術地圖道具、掩體工事、互動標靶、高爆油桶與補給系統
 * ============================================================================
 * 支援地圖：
 * 1. firing_range / black_ops_tactical_range：
 *    【黑色行動戰術評估靶場】60 × 80 單位（6 × 8 共 48 個 10 × 10 區塊，雙層挑高 7.2 單位）
 *    - 西側（X: 0~20, Z: 0~80）：改槍台、LED 槍架、4 射擊隔間、10M~50M 標線、天花板電動滑軌與防跳彈鋼板、25m/45m 可翻轉抗彈鋼靶、45°吸彈斜坡
 *    - 中央（X: 20~30, Z: 0~80）：戰術簡報控制室、防彈玻璃觀察長廊、CQB 破門入口與轉角凸面鏡
 *    - 東側（X: 30~60, Z: 0~50）：CQB 室內近戰模擬屋（2.0 模數隔牆、人質/敵人雙靶、雙門交火室、1.8m 二層狙擊平台、U 型辦公區、炸彈目標房）
 *    - 東南（X: 30~60, Z: 50~80）：低姿橫樑（1.3/1.0/0.6m）、攀爬懸掛牆（1.1/1.8/2.4m）、3.6m 雙向 25°斜坡與 18 階剪刀樓梯測試台
 * 2. zero_degree_server_vault：【極地數據中心：零度伺服器機房】100 × 100 單位（10 × 10 區塊）
 * 3. pier_24_rain_terminal：【暴雨貨運站：24號高架月台】120 × 90 單位（12 × 9 區塊）
 * 4. midnight_broadcast_studio：【廢棄電視台演播廳：午夜頻道】110 × 110 單位（11 × 11 區塊）
 * 5. outpost_lone_wolf：【沙漠前線雷達哨站：孤狼陣地】130 × 130 單位（13 × 13 區塊）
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
    // 1. 五大地圖標準規格常數
    // ========================================================================

    const MAP_IDS = Object.freeze({
        BLACK_OPS_RANGE: 'firing_range',
        BLACK_OPS_RANGE_ALIAS: 'black_ops_tactical_range',
        SERVER_VAULT: 'zero_degree_server_vault',
        RAIN_TERMINAL: 'pier_24_rain_terminal',
        BROADCAST_STUDIO: 'midnight_broadcast_studio',
        OUTPOST_LONE_WOLF: 'outpost_lone_wolf'
    });

    const MAP_SPECS = Object.freeze({
        firing_range: {
            width: 60,
            depth: 80,
            gridX: 6,
            gridZ: 8,
            cellSize: 10,
            ceilingY: 7.2,
            wallThickness: 0.4
        },
        zero_degree_server_vault: {
            width: 100,
            depth: 100,
            gridX: 10,
            gridZ: 10,
            cellSize: 10,
            ceilingY: 7.2,
            upperDeckY: 3.6
        },
        pier_24_rain_terminal: {
            width: 120,
            depth: 90,
            gridX: 12,
            gridZ: 9,
            cellSize: 10,
            ceilingY: 14.0
        },
        midnight_broadcast_studio: {
            width: 110,
            depth: 110,
            gridX: 11,
            gridZ: 11,
            cellSize: 10,
            ceilingY: 7.2
        },
        outpost_lone_wolf: {
            width: 130,
            depth: 130,
            gridX: 13,
            gridZ: 13,
            cellSize: 10,
            ceilingY: 16.0
        }
    });

    // 西側主靶場 4 條射擊道中心 X 座標（沿 Z=15 橫向排列 4 個寬 4.0 單位隔間，X: 2~18）
    const RANGE_LANE_X = Object.freeze([4.0, 8.0, 12.0, 16.0]);
    const RANGE_RAIL_TARGET_Z = Object.freeze([25.0, 35.0, 45.0, 60.0]);

    const BARREL_RADIUS = 0.52;
    const BARREL_HEIGHT = 1.35;
    const PICKUP_COLLECT_RADIUS = 1.65;

    // ========================================================================
    // 2. 確定性工具與 2D 空間雜湊網格（SpatialCoverGrid）
    // ========================================================================

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function snapToGrid(val, step) {
        const s = step || 2.0;
        return Math.round(val / s) * s;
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

    class SpatialCoverGrid {
        constructor(cellSize) {
            this.cellSize = cellSize || 10.0;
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
            const maxDist = maxDistance > 0 ? maxDistance : 400.0;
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
                Math.min(origin.x, endX) - 1.5,
                Math.min(origin.z, endZ) - 1.5,
                Math.max(origin.x, endX) + 1.5,
                Math.max(origin.z, endZ) + 1.5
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
    // 3. 程序化戰術貼圖產生器（靶紙、人質靶、距離標線、警示條、直升機坪 H）
    // ========================================================================

    function createCanvasTexture(THREE, disposables, w, h, drawFn, repeatX, repeatY) {
        if (!THREE || typeof document === 'undefined') return null;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        drawFn(ctx, w, h);

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        if (repeatX || repeatY) {
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.repeat.set(repeatX || 1, repeatY || 1);
        }
        disposables.push(tex);
        return tex;
    }

    function buildProceduralTextures(THREE, disposables) {
        const textures = {};

        // 1. 橡膠防滑墊紋理
        textures.rubber = createCanvasTexture(THREE, disposables, 256, 256, (ctx, w, h) => {
            ctx.fillStyle = '#1b1d20';
            ctx.fillRect(0, 0, w, h);
            for (let y = 8; y < h; y += 16) {
                for (let x = 8; x < w; x += 16) {
                    ctx.fillStyle = '#2c3036';
                    ctx.fillRect(x, y, 6, 6);
                }
            }
        }, 2, 2);

        // 2. 金字塔吸音海綿紋理
        textures.acousticFoam = createCanvasTexture(THREE, disposables, 256, 256, (ctx, w, h) => {
            ctx.fillStyle = '#25282c';
            ctx.fillRect(0, 0, w, h);
            const cell = 32;
            for (let y = 0; y < h; y += cell) {
                for (let x = 0; x < w; x += cell) {
                    ctx.fillStyle = '#33373d';
                    ctx.beginPath();
                    ctx.moveTo(x, y);
                    ctx.lineTo(x + cell, y);
                    ctx.lineTo(x + cell * 0.5, y + cell * 0.5);
                    ctx.closePath();
                    ctx.fill();

                    ctx.fillStyle = '#181a1d';
                    ctx.beginPath();
                    ctx.moveTo(x + cell, y + cell);
                    ctx.lineTo(x, y + cell);
                    ctx.lineTo(x + cell * 0.5, y + cell * 0.5);
                    ctx.closePath();
                    ctx.fill();
                }
            }
        }, 4, 3);

        // 3. 黃黑斜紋警示條
        textures.hazardStripe = createCanvasTexture(THREE, disposables, 256, 64, (ctx, w, h) => {
            ctx.fillStyle = '#e5a91a';
            ctx.fillRect(0, 0, w, h);
            ctx.fillStyle = '#181a1c';
            for (let x = -64; x < w + 64; x += 48) {
                ctx.beginPath();
                ctx.moveTo(x, 0);
                ctx.lineTo(x + 24, 0);
                ctx.lineTo(x - 8, h);
                ctx.lineTo(x - 32, h);
                ctx.closePath();
                ctx.fill();
            }
        }, 4, 1);

        // 4. 標準人形戰術靶紙（持槍敵人）
        textures.enemyTarget = createCanvasTexture(THREE, disposables, 256, 512, (ctx, w, h) => {
            ctx.fillStyle = '#bfa882';
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = '#352e24';
            ctx.lineWidth = 5;
            ctx.strokeRect(8, 8, w - 16, h - 16);

            // 剪影
            ctx.fillStyle = '#262421';
            ctx.beginPath();
            ctx.arc(w * 0.5, 88, 30, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillRect(w * 0.5 - 50, 126, 100, 160);
            ctx.fillRect(w * 0.5 - 44, 286, 36, 178);
            ctx.fillRect(w * 0.5 + 8, 286, 36, 178);

            // 紅色致死區標記
            ctx.strokeStyle = '#b71c1c';
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(w * 0.5, 88, 16, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(w * 0.5, 195, 30, 44, 0, 0, Math.PI * 2);
            ctx.stroke();
        });

        // 5. 舉雙手人質靶紙（禁射標示）
        textures.hostageTarget = createCanvasTexture(THREE, disposables, 256, 512, (ctx, w, h) => {
            ctx.fillStyle = '#d4e2ec';
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = '#1565c0';
            ctx.lineWidth = 6;
            ctx.strokeRect(8, 8, w - 16, h - 16);

            ctx.fillStyle = '#1e3a5f';
            ctx.beginPath();
            ctx.arc(w * 0.5, 110, 28, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillRect(w * 0.5 - 42, 146, 84, 155);
            // 高舉雙手
            ctx.fillRect(w * 0.5 - 74, 56, 24, 115);
            ctx.fillRect(w * 0.5 + 50, 56, 24, 115);
            ctx.fillRect(w * 0.5 - 36, 301, 30, 160);
            ctx.fillRect(w * 0.5 + 6, 301, 30, 160);

            ctx.fillStyle = '#0d47a1';
            ctx.font = 'bold 28px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('NO SHOOT', w * 0.5, 492);
        });

        // 6. 直升機停機坪「H」標誌
        textures.helipadH = createCanvasTexture(THREE, disposables, 256, 256, (ctx, w, h) => {
            ctx.fillStyle = '#5c6066';
            ctx.fillRect(0, 0, w, h);
            ctx.strokeStyle = '#f5f5f5';
            ctx.lineWidth = 12;
            ctx.beginPath();
            ctx.arc(w * 0.5, h * 0.5, 106, 0, Math.PI * 2);
            ctx.stroke();

            ctx.fillStyle = '#f5f5f5';
            ctx.fillRect(76, 58, 24, 140);
            ctx.fillRect(156, 58, 24, 140);
            ctx.fillRect(76, 116, 104, 24);
        });

        return textures;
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
            this.currentMapId = MAP_IDS.BLACK_OPS_RANGE;

            this.rootGroup = null;
            this.props = [];
            this.barrels = [];
            this.pickups = [];
            this.spawnPoints = [];
            this.registeredStaticColliderIds = [];
            this.spatialGrid = new SpatialCoverGrid(10.0);

            this._movingTargets = [];
            this._flipSteelTargets = [];
            this._warningBeacons = [];
            this._elapsedTime = 0;
            this._nextPickupSeq = 1;
            this._disposables = [];
            this._unsubscribers = [];
            this._sharedTextures = null;
            this._materials = null;
        }

        _resolveMapId(optsMapId) {
            let rawId = optsMapId;
            if (!rawId && GameState && typeof GameState.get === 'function') {
                const isRange = Boolean(GameState.get('match.isFiringRange', false));
                const stateMap = GameState.get('world.mapId', null);
                if (isRange) return MAP_IDS.BLACK_OPS_RANGE;
                rawId = stateMap;
            }
            if (rawId === MAP_IDS.BLACK_OPS_RANGE_ALIAS || rawId === MAP_IDS.BLACK_OPS_RANGE) {
                return MAP_IDS.BLACK_OPS_RANGE;
            }
            if (rawId === MAP_IDS.SERVER_VAULT ||
                rawId === MAP_IDS.RAIN_TERMINAL ||
                rawId === MAP_IDS.BROADCAST_STUDIO ||
                rawId === MAP_IDS.OUTPOST_LONE_WOLF) {
                return rawId;
            }
            return MAP_IDS.BLACK_OPS_RANGE;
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

        _initSharedMaterials(THREE) {
            this._sharedTextures = buildProceduralTextures(THREE, this._disposables);
            const createMat = (opts) => {
                const m = new THREE.MeshStandardMaterial(opts);
                this._disposables.push(m);
                return m;
            };

            this._materials = {
                darkCharcoalWall: createMat({ color: 0x26292e, roughness: 0.86, metalness: 0.18 }),
                acousticFoam: createMat({
                    color: 0x2a2e33,
                    map: this._sharedTextures.acousticFoam,
                    roughness: 0.94,
                    metalness: 0.05
                }),
                matteBlackSteel: createMat({ color: 0x1b1e22, roughness: 0.42, metalness: 0.86 }),
                galvanizedSteel: createMat({ color: 0x5c646e, roughness: 0.36, metalness: 0.88 }),
                concrete: createMat({ color: 0x7c8288, roughness: 0.88, metalness: 0.06 }),
                concreteDark: createMat({ color: 0x52575e, roughness: 0.86, metalness: 0.08 }),
                plywood: createMat({ color: 0x8f6b43, roughness: 0.82, metalness: 0.06 }),
                woodCrate: createMat({ color: 0x755233, roughness: 0.84, metalness: 0.06 }),
                rubber: createMat({
                    color: 0x1e2125,
                    map: this._sharedTextures.rubber,
                    roughness: 0.9,
                    metalness: 0.1
                }),
                bulletproofGlass: createMat({
                    color: 0x88c8d8,
                    roughness: 0.12,
                    metalness: 0.15,
                    transparent: true,
                    opacity: 0.34
                }),
                cyanHoloGlass: createMat({
                    color: 0x29b6f6,
                    emissive: 0x0288d1,
                    emissiveIntensity: 0.55,
                    roughness: 0.15,
                    metalness: 0.1,
                    transparent: true,
                    opacity: 0.62
                }),
                coolWhiteLed: createMat({
                    color: 0xe8f4ff,
                    emissive: 0xcce8ff,
                    emissiveIntensity: 1.4,
                    roughness: 0.2
                }),
                warmYellowLed: createMat({
                    color: 0xffd54f,
                    emissive: 0xffb300,
                    emissiveIntensity: 1.25,
                    roughness: 0.25
                }),
                redBeacon: createMat({
                    color: 0xff1744,
                    emissive: 0xd50000,
                    emissiveIntensity: 1.6,
                    roughness: 0.2
                }),
                greenIndicator: createMat({
                    color: 0x00e676,
                    emissive: 0x00c853,
                    emissiveIntensity: 1.3,
                    roughness: 0.25
                }),
                hazardStripe: createMat({
                    color: 0xffffff,
                    map: this._sharedTextures.hazardStripe,
                    roughness: 0.55,
                    metalness: 0.35
                }),
                oliveMilitary: createMat({ color: 0x4b593c, roughness: 0.82, metalness: 0.15 }),
                sandbag: createMat({ color: 0x9b8969, roughness: 0.92, metalness: 0.04 }),
                containerRed: createMat({ color: 0x9e2a2b, roughness: 0.58, metalness: 0.45 }),
                containerBlue: createMat({ color: 0x234e70, roughness: 0.58, metalness: 0.45 }),
                desertCamo: createMat({ color: 0xb59e7a, roughness: 0.78, metalness: 0.22 }),
                serverRack: createMat({ color: 0x16191e, roughness: 0.44, metalness: 0.78 }),
                whiteRadarDome: createMat({ color: 0xedf1f5, roughness: 0.45, metalness: 0.12 }),
                helipadMat: createMat({
                    color: 0xffffff,
                    map: this._sharedTextures.helipadH,
                    roughness: 0.85,
                    metalness: 0.05
                })
            };
        }

        _rebuildForCurrentMap() {
            const THREE = global.THREE;
            this.clear();
            this._initSharedMaterials(THREE);

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'MapPropsCovers_' + this.currentMapId;
            this.scene.add(this.rootGroup);

            this._barrelQueue = [];
            this._pickupQueue = [];

            if (this.currentMapId === MAP_IDS.BLACK_OPS_RANGE) {
                this._buildBlackOpsTacticalRange(THREE);
            } else if (this.currentMapId === MAP_IDS.SERVER_VAULT) {
                this._buildZeroDegreeServerVault(THREE);
            } else if (this.currentMapId === MAP_IDS.RAIN_TERMINAL) {
                this._buildPier24RainTerminal(THREE);
            } else if (this.currentMapId === MAP_IDS.BROADCAST_STUDIO) {
                this._buildMidnightBroadcastStudio(THREE);
            } else if (this.currentMapId === MAP_IDS.OUTPOST_LONE_WOLF) {
                this._buildOutpostLoneWolf(THREE);
            }

            this._registerStaticColliders();
            this.spawnBarrels();
            this.spawnInitialPickups();
        }

        // ====================================================================
        // 5. 通用幾何建構輔助（自動註冊空間雜湊與物理 AABB）
        // ====================================================================

        _addBox(THREE, opts) {
            const {
                id,
                x,
                y, // 底面 Y 座標（baseY）
                z,
                w,
                h,
                d,
                rotX = 0,
                rotY = 0,
                rotZ = 0,
                material,
                kind = 'cover',
                surfaceType = 'concrete',
                blocksMovement = true,
                blocksBullets = true,
                castShadow = true,
                receiveShadow = true
            } = opts;

            const geo = new THREE.BoxGeometry(w, h, d);
            this._disposables.push(geo);

            const mesh = new THREE.Mesh(geo, material || this._materials.concrete);
            mesh.name = id || ('prop_' + this.props.length);
            mesh.position.set(x, y + h * 0.5, z);
            if (rotX) mesh.rotation.x = rotX;
            if (rotY) mesh.rotation.y = rotY;
            if (rotZ) mesh.rotation.z = rotZ;
            mesh.castShadow = castShadow;
            mesh.receiveShadow = receiveShadow;
            this.rootGroup.add(mesh);

            if (blocksMovement || blocksBullets) {
                const aabb = computeRotatedAABB(x, y, z, w, h, d, rotY);
                const entry = {
                    id: mesh.name,
                    kind: kind,
                    surfaceType: surfaceType,
                    blocksMovement: Boolean(blocksMovement),
                    blocksBullets: Boolean(blocksBullets),
                    aabb: aabb,
                    mesh: mesh
                };
                this.props.push(entry);
                this.spatialGrid.insert(entry);
            }
            return mesh;
        }

        _addCylinder(THREE, opts) {
            const {
                id,
                x,
                y,
                z,
                radiusTop,
                radiusBottom,
                h,
                radialSegments = 16,
                material,
                kind = 'pillar',
                surfaceType = 'metal',
                blocksMovement = true,
                blocksBullets = true
            } = opts;

            const geo = new THREE.CylinderGeometry(radiusTop, radiusBottom, h, radialSegments);
            this._disposables.push(geo);

            const mesh = new THREE.Mesh(geo, material || this._materials.galvanizedSteel);
            mesh.name = id || ('cyl_' + this.props.length);
            mesh.position.set(x, y + h * 0.5, z);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            this.rootGroup.add(mesh);

            const r = Math.max(radiusTop, radiusBottom);
            if (blocksMovement || blocksBullets) {
                const entry = {
                    id: mesh.name,
                    kind: kind,
                    surfaceType: surfaceType,
                    blocksMovement: Boolean(blocksMovement),
                    blocksBullets: Boolean(blocksBullets),
                    aabb: {
                        minX: x - r,
                        maxX: x + r,
                        minY: y,
                        maxY: y + h,
                        minZ: z - r,
                        maxZ: z + r
                    },
                    mesh: mesh
                };
                this.props.push(entry);
                this.spatialGrid.insert(entry);
            }
            return mesh;
        }

        _addStaircase(THREE, opts) {
            const {
                idPrefix,
                startX,
                startY,
                startZ,
                dirX = 0,
                dirZ = 1,
                width = 2.4,
                steps = 18,
                stepRise = 0.2,
                stepRun = 0.3,
                material
            } = opts;

            for (let s = 0; s < steps; s++) {
                const h = stepRise * (s + 1);
                const cx = startX + dirX * (stepRun * (s + 0.5));
                const cz = startZ + dirZ * (stepRun * (s + 0.5));
                const w = dirX !== 0 ? stepRun : width;
                const d = dirZ !== 0 ? stepRun : width;
                this._addBox(THREE, {
                    id: `${idPrefix}_step_${s}`,
                    x: cx,
                    y: startY,
                    z: cz,
                    w: w,
                    h: h,
                    d: d,
                    material: material || this._materials.concrete,
                    kind: 'stair_step',
                    surfaceType: 'concrete',
                    blocksMovement: true,
                    blocksBullets: true
                });
            }
        }

        // ====================================================================
        // 6. 核心必做：【黑色行動戰術評估靶場】（60 × 80 單位，6 × 8 區塊）
        // ====================================================================

        _buildBlackOpsTacticalRange(THREE) {
            const W = 60.0;
            const D = 80.0;
            const H = 7.2;
            const T = 0.4;

            // 外圍封閉地下軍事設施結構牆（厚 0.4 單位，層高 7.2 單位）
            this._addBox(THREE, { id: 'bor_wall_west', x: -T * 0.5, y: 0, z: D * 0.5, w: T, h: H, d: D + T * 2, material: this._materials.darkCharcoalWall, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'bor_wall_east', x: W + T * 0.5, y: 0, z: D * 0.5, w: T, h: H, d: D + T * 2, material: this._materials.darkCharcoalWall, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'bor_wall_north', x: W * 0.5, y: 0, z: -T * 0.5, w: W, h: H, d: T, material: this._materials.darkCharcoalWall, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'bor_wall_south', x: W * 0.5, y: 0, z: D + T * 0.5, w: W, h: H, d: T, material: this._materials.darkCharcoalWall, surfaceType: 'concrete' });

            // ----------------------------------------------------------------
            // 一、 西側：主射擊長廊區（X: 0~20, Z: 0~80，共 16 個區塊）
            // ----------------------------------------------------------------

            // [0,0] 靠西牆長 8 單位、寬 1.2 單位工業鋼製改槍台 + 武器測試箱 + 顯示屏 + 冷白 LED 模組化槍架
            this._addBox(THREE, {
                id: 'bor_gunsmith_bench',
                x: 0.7,
                y: 0,
                z: 5.0,
                w: 1.2,
                h: 0.92,
                d: 8.0,
                material: this._materials.matteBlackSteel,
                kind: 'workbench',
                surfaceType: 'metal'
            });
            // 武器測試箱與電子顯示屏
            this._addBox(THREE, { id: 'bor_weapon_case_1', x: 0.65, y: 0.92, z: 2.6, w: 0.7, h: 0.24, d: 1.15, material: this._materials.oliveMilitary, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_weapon_case_2', x: 0.65, y: 0.92, z: 7.4, w: 0.7, h: 0.24, d: 1.15, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_diag_monitor', x: 0.5, y: 0.92, z: 5.0, w: 0.16, h: 0.58, d: 0.95, material: this._materials.cyanHoloGlass, surfaceType: 'glass' });
            // 牆面冷白 LED 背光模組化槍架
            this._addBox(THREE, { id: 'bor_gun_rack_led', x: 0.08, y: 1.4, z: 5.0, w: 0.06, h: 1.5, d: 6.4, material: this._materials.coolWhiteLed, blocksMovement: false, blocksBullets: false });
            this._addBox(THREE, { id: 'bor_gun_rack_frame', x: 0.14, y: 1.45, z: 5.0, w: 0.1, h: 1.4, d: 6.2, material: this._materials.matteBlackSteel, blocksMovement: false, blocksBullets: false });

            // [1,0] 雙開防爆氣密門（寬 2.4 × 高 2.4 單位，於 Z=0.2）＋綠色彈藥補給箱與急救包掛架
            this._addBox(THREE, { id: 'bor_blast_door_frame_l', x: 13.6, y: 0, z: 0.2, w: 0.3, h: 2.6, d: 0.45, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_blast_door_frame_r', x: 16.4, y: 0, z: 0.2, w: 0.3, h: 2.6, d: 0.45, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_blast_door_leaf', x: 15.0, y: 0, z: 0.15, w: 2.4, h: 2.4, d: 0.22, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_ammo_crate_stack', x: 17.6, y: 0, z: 1.1, w: 1.1, h: 0.85, d: 0.8, material: this._materials.oliveMilitary, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_medkit_wall_rack', x: 19.65, y: 1.2, z: 1.5, w: 0.25, h: 0.75, d: 0.55, material: this._materials.greenIndicator, surfaceType: 'metal' });

            // [0,1] & [1,1] 沿 Z = 15 橫向設置 4 個標準射擊隔間（寬 4.0 單位，隔板厚 0.2、高 2.4 + 強化防彈玻璃）
            const dividerX = [2.0, 6.0, 10.0, 14.0, 18.0];
            for (let dIdx = 0; dIdx < dividerX.length; dIdx++) {
                const dx = dividerX[dIdx];
                // 下部黑色防彈鋼板（Y: 0 ~ 1.2）
                this._addBox(THREE, {
                    id: `bor_booth_steel_${dIdx}`,
                    x: dx,
                    y: 0,
                    z: 15.0,
                    w: 0.2,
                    h: 1.2,
                    d: 2.2,
                    material: this._materials.matteBlackSteel,
                    surfaceType: 'metal'
                });
                // 上部強化防彈玻璃（Y: 1.2 ~ 2.4）
                this._addBox(THREE, {
                    id: `bor_booth_glass_${dIdx}`,
                    x: dx,
                    y: 1.2,
                    z: 15.0,
                    w: 0.12,
                    h: 1.2,
                    d: 2.2,
                    material: this._materials.bulletproofGlass,
                    surfaceType: 'glass'
                });
            }

            // 每個射擊位前方高 1.0 單位、深 1.0 單位橡膠防滑射擊桌 + 右側距離控制面板（紅/綠指示燈）
            for (let i = 0; i < RANGE_LANE_X.length; i++) {
                const lx = RANGE_LANE_X[i];
                this._addBox(THREE, {
                    id: `bor_shooting_table_${i}`,
                    x: lx,
                    y: 0,
                    z: 15.5,
                    w: 3.6,
                    h: 0.96,
                    d: 1.0,
                    material: this._materials.matteBlackSteel,
                    kind: 'bench',
                    surfaceType: 'metal'
                });
                this._addBox(THREE, {
                    id: `bor_shooting_rubber_${i}`,
                    x: lx,
                    y: 0.96,
                    z: 15.5,
                    w: 3.5,
                    h: 0.04,
                    d: 0.94,
                    material: this._materials.rubber,
                    blocksMovement: false,
                    blocksBullets: false
                });
                // 右側距離控制面板（紅/綠指示燈）
                this._addBox(THREE, {
                    id: `bor_ctrl_panel_${i}`,
                    x: lx + 1.45,
                    y: 1.0,
                    z: 15.35,
                    w: 0.36,
                    h: 0.14,
                    d: 0.28,
                    material: this._materials.galvanizedSteel,
                    blocksMovement: false,
                    blocksBullets: false
                });
                this._addBox(THREE, {
                    id: `bor_ctrl_led_green_${i}`,
                    x: lx + 1.38,
                    y: 1.14,
                    z: 15.35,
                    w: 0.08,
                    h: 0.04,
                    d: 0.08,
                    material: this._materials.greenIndicator,
                    blocksMovement: false,
                    blocksBullets: false
                });
                this._addBox(THREE, {
                    id: `bor_ctrl_led_red_${i}`,
                    x: lx + 1.52,
                    y: 1.14,
                    z: 15.35,
                    w: 0.08,
                    h: 0.04,
                    d: 0.08,
                    material: this._materials.redBeacon,
                    blocksMovement: false,
                    blocksBullets: false
                });
            }

            // [0,2] ~ [1,6] 50 公尺核心射擊靶道區（Z = 20, 30, 40, 50, 60 白色距離標線）
            const distMarks = [20.0, 30.0, 40.0, 50.0, 60.0];
            for (let m = 0; m < distMarks.length; m++) {
                this._addBox(THREE, {
                    id: `bor_dist_line_${(m + 1) * 10}m`,
                    x: 10.0,
                    y: 0.005,
                    z: distMarks[m],
                    w: 19.2,
                    h: 0.01,
                    d: 0.18,
                    material: this._materials.coolWhiteLed,
                    blocksMovement: false,
                    blocksBullets: false
                });
            }

            // 兩側牆面（X = 0.08 與 X = 19.92）金字塔吸音海綿板 ＋ 每隔 5 單位垂直暖黃色防爆檢修燈帶
            this._addBox(THREE, { id: 'bor_acoustic_west', x: 0.06, y: 0.4, z: 45.0, w: 0.12, h: 5.6, d: 54.0, material: this._materials.acousticFoam, blocksMovement: false, blocksBullets: false });
            this._addBox(THREE, { id: 'bor_acoustic_east', x: 19.74, y: 0.4, z: 45.0, w: 0.12, h: 5.6, d: 54.0, material: this._materials.acousticFoam, blocksMovement: false, blocksBullets: false });

            for (let lz = 20.0; lz <= 70.0; lz += 5.0) {
                this._addBox(THREE, { id: `bor_warm_strip_w_${lz}`, x: 0.15, y: 0.8, z: lz, w: 0.08, h: 4.8, d: 0.14, material: this._materials.warmYellowLed, blocksMovement: false, blocksBullets: false });
                this._addBox(THREE, { id: `bor_warm_strip_e_${lz}`, x: 19.65, y: 0.8, z: lz, w: 0.08, h: 4.8, d: 0.14, material: this._materials.warmYellowLed, blocksMovement: false, blocksBullets: false });
            }

            // 天花板結構（Y = 7.2）：4 條工字鋼電動滑軌 + 每間隔 8 單位向下傾斜 30°的 0.5 單位厚防跳彈鋼板擋牆
            for (let i = 0; i < RANGE_LANE_X.length; i++) {
                const lx = RANGE_LANE_X[i];
                this._addBox(THREE, {
                    id: `bor_overhead_ibeam_${i}`,
                    x: lx,
                    y: 6.85,
                    z: 45.0,
                    w: 0.18,
                    h: 0.25,
                    d: 58.0,
                    material: this._materials.galvanizedSteel,
                    blocksMovement: false,
                    blocksBullets: false
                });
            }

            for (let bz = 22.0; bz <= 70.0; bz += 8.0) {
                this._addBox(THREE, {
                    id: `bor_baffle_plate_${bz}`,
                    x: 10.0,
                    y: 5.6,
                    z: bz,
                    w: 19.4,
                    h: 1.35,
                    d: 0.5,
                    rotX: Math.PI / 6, // 向下傾斜 30 度
                    material: this._materials.matteBlackSteel,
                    kind: 'anti_ricochet_baffle',
                    surfaceType: 'metal'
                });
            }

            // [0,7] & [1,7] 靶道盡頭防彈背牆區：貼 Z=80 向下傾斜 45°重型橡膠碎屑與防彈鋼板吸彈斜坡（高 4.0 單位）
            this._addBox(THREE, {
                id: 'bor_bullet_trap_slope',
                x: 10.0,
                y: 0.0,
                z: 77.8,
                w: 19.6,
                h: 4.0,
                d: 4.2,
                rotX: Math.PI / 4,
                material: this._materials.rubber,
                kind: 'bullet_trap',
                surfaceType: 'rubber'
            });
            // 上方微弱紅色高危警示旋轉燈 + 角落大型工業排煙風機格柵
            const beaconMesh = this._addCylinder(THREE, {
                id: 'bor_danger_red_beacon',
                x: 10.0,
                y: 5.2,
                z: 79.4,
                radiusTop: 0.22,
                radiusBottom: 0.26,
                h: 0.42,
                material: this._materials.redBeacon,
                blocksMovement: false,
                blocksBullets: false
            });
            this._warningBeacons.push(beaconMesh);
            this._addBox(THREE, { id: 'bor_exhaust_grille_w', x: 2.2, y: 4.6, z: 79.7, w: 2.6, h: 2.0, d: 0.25, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_exhaust_grille_e', x: 17.8, y: 4.6, z: 79.7, w: 2.6, h: 2.0, d: 0.25, material: this._materials.galvanizedSteel, surfaceType: 'metal' });

            // ----------------------------------------------------------------
            // 二、 中央通道與觀察走廊區（X: 20~30, Z: 0~80，共 8 個區塊）
            // ----------------------------------------------------------------

            // 西牆（X = 20）實心混凝土隔音牆（Z: 0 ~ 72，留出南端通道連接）
            this._addBox(THREE, {
                id: 'bor_center_west_wall',
                x: 20.0,
                y: 0,
                z: 36.0,
                w: 0.4,
                h: H,
                d: 72.0,
                material: this._materials.concreteDark,
                surfaceType: 'concrete'
            });

            // [2,0] & [2,1] 戰術簡報與控制室（Z = 20 隔牆 + U 型多螢幕控制台 + 戰術沙盤桌 + 折疊椅 + 藍圖）
            this._addBox(THREE, { id: 'bor_briefing_south_wall_l', x: 22.0, y: 0, z: 20.0, w: 3.6, h: 3.2, d: 0.3, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_briefing_south_wall_r', x: 28.0, y: 0, z: 20.0, w: 3.6, h: 3.2, d: 0.3, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_briefing_south_glass', x: 25.0, y: 1.0, z: 20.0, w: 2.4, h: 2.2, d: 0.14, material: this._materials.bulletproofGlass, surfaceType: 'glass' });

            // U 型多螢幕監控控制台
            this._addBox(THREE, { id: 'bor_console_main', x: 25.0, y: 0, z: 4.2, w: 4.4, h: 0.85, d: 1.0, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_console_wing_l', x: 23.1, y: 0, z: 5.4, w: 0.9, h: 0.85, d: 2.2, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_console_wing_r', x: 26.9, y: 0, z: 5.4, w: 0.9, h: 0.85, d: 2.2, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_console_screens', x: 25.0, y: 0.88, z: 3.9, w: 3.8, h: 0.65, d: 0.12, material: this._materials.cyanHoloGlass, surfaceType: 'glass' });

            // 戰術沙盤桌 & 折疊椅 & 地圖藍圖
            this._addBox(THREE, { id: 'bor_sandtable_base', x: 25.0, y: 0, z: 12.5, w: 2.4, h: 0.88, d: 3.4, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'bor_sandtable_holo', x: 25.0, y: 0.88, z: 12.5, w: 2.1, h: 0.12, d: 3.1, material: this._materials.cyanHoloGlass, blocksMovement: false, blocksBullets: false });
            this._addBox(THREE, { id: 'bor_blueprint_board', x: 20.28, y: 1.2, z: 11.0, w: 0.1, h: 1.8, d: 4.2, material: this._materials.cyanHoloGlass, blocksMovement: false, blocksBullets: false });

            // [2,2] ~ [2,5] 東牆（X = 30）防彈玻璃中央觀察長廊（Y: 1.0~2.6 全線防彈玻璃觀察窗）
            this._addBox(THREE, { id: 'bor_obs_wall_lower', x: 30.0, y: 0, z: 30.0, w: 0.4, h: 1.0, d: 60.0, material: this._materials.darkCharcoalWall, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'bor_obs_glass_window', x: 30.0, y: 1.0, z: 35.0, w: 0.18, h: 1.6, d: 48.0, material: this._materials.bulletproofGlass, surfaceType: 'glass' });
            this._addBox(THREE, { id: 'bor_obs_wall_upper', x: 30.0, y: 2.6, z: 30.0, w: 0.4, h: 4.6, d: 60.0, material: this._materials.darkCharcoalWall, surfaceType: 'concrete' });

            // 走廊每隔 10 單位長條金屬休息椅與消防栓箱
            for (let cz = 25.0; cz <= 55.0; cz += 10.0) {
                this._addBox(THREE, { id: `bor_obs_bench_${cz}`, x: 21.2, y: 0, z: cz, w: 0.7, h: 0.46, d: 2.4, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
                this._addBox(THREE, { id: `bor_fire_cabinet_${cz}`, x: 20.32, y: 1.0, z: cz + 3.0, w: 0.24, h: 0.75, d: 0.5, material: this._materials.redBeacon, surfaceType: 'metal' });
            }

            // [2,6] & [2,7] CQB 模擬屋準備閘門區（Z = 64 附近破門入口，門旁計時器紅綠燈與閃光彈補給箱）
            this._addBox(THREE, { id: 'bor_cqb_gate_wall_n', x: 30.0, y: 0, z: 61.7, w: 0.4, h: 3.0, d: 3.4, material: this._materials.darkCharcoalWall, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'bor_cqb_gate_wall_s', x: 30.0, y: 0, z: 72.3, w: 0.4, h: 3.0, d: 15.4, material: this._materials.darkCharcoalWall, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'bor_cqb_gate_lintel', x: 30.0, y: 2.2, z: 64.0, w: 0.4, h: 0.8, d: 1.2, material: this._materials.darkCharcoalWall, surfaceType: 'concrete' });
            // 重型標準木門（寬 1.2 × 高 2.2 單位，半開狀態）
            this._addBox(THREE, { id: 'bor_cqb_breach_door', x: 30.45, y: 0, z: 63.45, w: 0.12, h: 2.2, d: 1.15, rotY: -1.15, material: this._materials.plywood, kind: 'breach_door', surfaceType: 'wood' });
            // 計時器紅綠燈與閃光彈補給箱
            this._addBox(THREE, { id: 'bor_cqb_timer_box', x: 29.72, y: 1.6, z: 62.7, w: 0.16, h: 0.45, d: 0.3, material: this._materials.greenIndicator, blocksMovement: false, blocksBullets: false });
            this._addBox(THREE, { id: 'bor_flashbang_crate', x: 29.2, y: 0, z: 61.5, w: 0.85, h: 0.65, d: 1.1, material: this._materials.oliveMilitary, surfaceType: 'metal' });
            // [2,7] 轉角凸面廣角防撞鏡
            this._addCylinder(THREE, { id: 'bor_convex_mirror', x: 20.5, y: 2.3, z: 79.4, radiusTop: 0.45, radiusBottom: 0.45, h: 0.08, material: this._materials.galvanizedSteel, blocksMovement: false, blocksBullets: false });

            // ----------------------------------------------------------------
            // 三、 東側：CQB 室內近戰模擬屋（Killhouse，X: 30~60, Z: 0~50，高 3.0m，2.0m 模數）
            // ----------------------------------------------------------------
            const KH_H = 3.0;
            const KH_T = 0.24;
            const khWall = (id, x, z, w, d, y = 0, h = KH_H) => {
                this._addBox(THREE, {
                    id,
                    x,
                    y,
                    z,
                    w,
                    h,
                    d,
                    material: this._materials.plywood,
                    kind: 'killhouse_wall',
                    surfaceType: 'wood'
                });
            };

            // Killhouse 南側外邊界牆（Z = 50，X: 30~60）
            khWall('kh_south_boundary', 45.0, 50.0, 30.0, KH_T);

            // [3,4], [4,4], [5,4] 入口玄關與 L 型走廊（Z: 40~50）
            // 狹窄玄關隔牆（Z = 44，X: 30~48，留出 [5,4] 東側 90 度死角通道 X: 48~60）
            khWall('kh_corridor_north_w', 35.0, 44.0, 10.0, KH_T);
            // 兩扇標準尺寸窗洞（X: 40~48，窗台高 1.0，窗頂 2.2）
            khWall('kh_corridor_win_sill', 44.0, 44.0, 8.0, KH_T, 0, 1.0);
            khWall('kh_corridor_win_lintel', 44.0, 44.0, 8.0, KH_T, 2.2, 0.8);
            khWall('kh_corridor_win_pier', 44.0, 44.0, 1.6, KH_T, 1.0, 1.2);

            // 玄關正面高 1.2 單位木箱掩體 + 轉折處彈出式敵人紙靶
            this._addBox(THREE, { id: 'kh_entry_crate_cover', x: 34.0, y: 0, z: 47.0, w: 1.6, h: 1.2, d: 1.2, material: this._materials.woodCrate, surfaceType: 'wood' });
            // [5,4] 盡頭 90 度死角輪胎掩體堆
            this._addCylinder(THREE, { id: 'kh_tire_stack_1', x: 57.5, y: 0, z: 48.0, radiusTop: 0.55, radiusBottom: 0.55, h: 1.15, material: this._materials.rubber, surfaceType: 'rubber' });
            this._addCylinder(THREE, { id: 'kh_tire_stack_2', x: 56.3, y: 0, z: 48.3, radiusTop: 0.55, radiusBottom: 0.55, h: 0.85, material: this._materials.rubber, surfaceType: 'rubber' });

            // [3,2], [4,2], [3,3], [4,3] 中央客廳與雙門交火室（X: 30~50, Z: 20~40）
            // [3,3] 客廳沙發與茶幾掩體
            this._addBox(THREE, { id: 'kh_living_sofa', x: 34.0, y: 0, z: 34.0, w: 3.2, h: 0.85, d: 1.1, material: this._materials.darkCharcoalWall, surfaceType: 'wood' });
            this._addBox(THREE, { id: 'kh_living_table', x: 34.0, y: 0, z: 36.2, w: 1.8, h: 0.55, d: 0.9, material: this._materials.woodCrate, surfaceType: 'wood' });

            // [4,3] 與 [4,2] 之間雙門洞隔牆（Z = 30，X: 30~50）
            khWall('kh_double_door_wall_w', 35.0, 30.0, 10.0, KH_T);
            khWall('kh_double_door_wall_c', 45.0, 30.0, 2.8, KH_T);
            khWall('kh_double_door_wall_e', 49.0, 30.0, 2.0, KH_T);
            khWall('kh_double_door_lintel_1', 42.0, 30.0, 3.2, KH_T, 2.2, 0.8);
            khWall('kh_double_door_lintel_2', 47.2, 30.0, 1.6, KH_T, 2.2, 0.8);
            // 門洞旁高 1.8 單位木質書架掩體（練習左右螃蟹步拉槍）
            this._addBox(THREE, { id: 'kh_bookshelf_cover_1', x: 41.2, y: 0, z: 31.6, w: 1.4, h: 1.8, d: 0.5, material: this._materials.woodCrate, surfaceType: 'wood' });
            this._addBox(THREE, { id: 'kh_bookshelf_cover_2', x: 48.2, y: 0, z: 28.4, w: 1.4, h: 1.8, d: 0.5, material: this._materials.woodCrate, surfaceType: 'wood' });

            // [5,2] & [5,3] 東側狙擊長廊與高 1.8 單位（6 階台階）鋼結構二層觀察平台（X: 50~60, Z: 20~40）
            khWall('kh_sniper_gallery_div_s', 50.0, 36.0, KH_T, 8.0);
            khWall('kh_sniper_gallery_div_n', 50.0, 23.0, KH_T, 6.0);
            // 二層鋼結構平台（Y = 1.8，X: 52~58, Z: 26~34）
            this._addBox(THREE, {
                id: 'kh_sniper_platform_deck',
                x: 55.0,
                y: 1.65,
                z: 30.0,
                w: 6.0,
                h: 0.15,
                d: 8.0,
                material: this._materials.galvanizedSteel,
                kind: 'elevated_deck',
                surfaceType: 'metal'
            });
            // 平台 1.1 單位高鋼管護欄（西側朝向中央交火室）
            this._addBox(THREE, { id: 'kh_sniper_rail_w', x: 52.1, y: 1.8, z: 30.0, w: 0.08, h: 1.1, d: 8.0, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            // 6 階台階（每階高 0.3 × 深 0.4 單位，從 Z=36.4 登上 Z=34.0）
            this._addStaircase(THREE, {
                idPrefix: 'kh_platform_stairs',
                startX: 56.5,
                startY: 0,
                startZ: 36.4,
                dirX: 0,
                dirZ: -1,
                width: 2.0,
                steps: 6,
                stepRise: 0.3,
                stepRun: 0.4,
                material: this._materials.galvanizedSteel
            });

            // [3,1] & [4,1] U 型辦公室隔斷擋板區 + 4 組辦公桌椅掩體（X: 30~50, Z: 10~20）
            khWall('kh_office_south_wall', 39.0, 20.0, 18.0, KH_T);
            khWall('kh_office_north_wall', 41.0, 10.0, 18.0, KH_T);
            const deskCoords = [
                [34.0, 14.0], [34.0, 17.5],
                [42.0, 14.0], [42.0, 17.5]
            ];
            for (let dk = 0; dk < deskCoords.length; dk++) {
                const [dx, dz] = deskCoords[dk];
                this._addBox(THREE, { id: `kh_office_desk_${dk}`, x: dx, y: 0, z: dz, w: 2.2, h: 0.78, d: 1.0, material: this._materials.woodCrate, surfaceType: 'wood' });
                this._addBox(THREE, { id: `kh_office_partition_${dk}`, x: dx, y: 0.78, z: dz - 0.45, w: 2.2, h: 0.55, d: 0.08, material: this._materials.darkCharcoalWall, surfaceType: 'wood' });
            }

            // [5,1] 最終目標房間（X: 50~60, Z: 10~20）：中央模擬炸彈／情報箱模型
            khWall('kh_bomb_room_west_s', 50.0, 17.5, KH_T, 5.0);
            khWall('kh_bomb_room_west_n', 50.0, 11.5, KH_T, 3.0);
            this._addBox(THREE, { id: 'kh_bomb_pedestal', x: 55.0, y: 0, z: 15.0, w: 1.2, h: 0.65, d: 1.2, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'kh_bomb_intel_case', x: 55.0, y: 0.65, z: 15.0, w: 0.85, h: 0.38, d: 0.62, material: this._materials.redBeacon, surfaceType: 'metal' });

            // [3,0], [4,0], [5,0] 沿 Z = 0 牆面貫通撤離走廊（X: 30~60, Z: 0~10）

            // ----------------------------------------------------------------
            // 四、 東南側：身法與障礙極限測試場（X: 30~60, Z: 50~80，共 9 個區塊）
            // ----------------------------------------------------------------

            // [3,5], [4,5], [5,5] 低姿滑鏟與蹲行通道區（3 條寬 3.0 單位測試道，離地 1.3 / 1.0 / 0.6 單位黃黑鋼樑）
            const beamSpecs = [
                { x: 35.0, clearH: 1.3, label: 'crouch_1_3m' },
                { x: 45.0, clearH: 1.0, label: 'slide_1_0m' },
                { x: 55.0, clearH: 0.6, label: 'prone_0_6m' }
            ];
            for (let b = 0; b < beamSpecs.length; b++) {
                const sp = beamSpecs[b];
                // 兩側立柱
                this._addBox(THREE, { id: `bor_beam_post_l_${sp.label}`, x: sp.x - 1.65, y: 0, z: 55.0, w: 0.25, h: 2.6, d: 0.25, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
                this._addBox(THREE, { id: `bor_beam_post_r_${sp.label}`, x: sp.x + 1.65, y: 0, z: 55.0, w: 0.25, h: 2.6, d: 0.25, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
                // 黃黑警示條鋼製橫樑（底部精確離地 sp.clearH）
                this._addBox(THREE, {
                    id: `bor_hazard_beam_${sp.label}`,
                    x: sp.x,
                    y: sp.clearH,
                    z: 55.0,
                    w: 3.0,
                    h: 0.35,
                    d: 0.45,
                    material: this._materials.hazardStripe,
                    kind: 'low_clearance_beam',
                    surfaceType: 'metal'
                });
            }

            // [3,6], [4,6], [5,6] 攀爬越障與懸掛測試區（高 1.1 / 1.8 / 2.4 單位混凝土測試牆體）
            const climbHeights = [1.1, 1.8, 2.4];
            const climbX = [35.0, 45.0, 55.0];
            for (let c = 0; c < climbHeights.length; c++) {
                const ch = climbHeights[c];
                this._addBox(THREE, {
                    id: `bor_climb_wall_${ch}m`,
                    x: climbX[c],
                    y: 0,
                    z: 64.0,
                    w: 3.6,
                    h: ch,
                    d: 0.45,
                    material: this._materials.concrete,
                    kind: 'climb_wall',
                    surfaceType: 'concrete'
                });
            }

            // [3,7], [4,7], [5,7] 階梯與斜坡步態測試台（寬 12 × 高 3.6 單位，西側 25°斜坡，東側 18 階剪刀樓梯）
            // 中央台頂平台（X: 42~48, Y: 3.6, Z: 71~79）
            this._addBox(THREE, {
                id: 'bor_gait_summit_deck',
                x: 45.0,
                y: 0,
                z: 75.0,
                w: 6.0,
                h: 3.6,
                d: 8.0,
                material: this._materials.concrete,
                kind: 'gait_platform',
                surfaceType: 'concrete'
            });
            // 西側 25 度傾角防滑斜坡（水平跨度 3.6 / tan(25°) ≈ 7.72 單位，從 X=34.28 升至 X=42.0）
            const rampSpan = 7.72;
            const rampSlopeLen = Math.hypot(rampSpan, 3.6);
            this._addBox(THREE, {
                id: 'bor_gait_west_ramp',
                x: 42.0 - rampSpan * 0.5,
                y: 1.65,
                z: 75.0,
                w: rampSlopeLen,
                h: 0.25,
                d: 6.0,
                rotZ: (25 * Math.PI) / 180,
                material: this._materials.rubber,
                kind: 'gait_ramp',
                surfaceType: 'rubber'
            });
            // 東側 18 階標準剪刀樓梯（每階高 0.2 × 深 0.3 單位，從 X=53.4 向西攀升至 X=48.0）
            this._addStaircase(THREE, {
                idPrefix: 'bor_gait_east_stairs',
                startX: 53.4,
                startY: 0,
                startZ: 75.0,
                dirX: -1,
                dirZ: 0,
                width: 6.0,
                steps: 18,
                stepRise: 0.2,
                stepRun: 0.3,
                material: this._materials.concrete
            });

            // 戰術補給箱置於武器整備區
            this._pickupQueue.push(
                { x: 2.2, z: 5.0, type: 'supply', hintY: 0 },
                { x: 17.6, z: 2.2, type: 'armor_plate', hintY: 0 }
            );
        }

        // ====================================================================
        // 7. 地圖一：【極地數據中心：零度伺服器機房】（100 × 100 單位，10 × 10）
        // ====================================================================

        _buildZeroDegreeServerVault(THREE) {
            const S = 100.0;
            const H = 7.2;

            // 外圍封閉牆體
            this._addBox(THREE, { id: 'sv_wall_w', x: -0.2, y: 0, z: 50, w: 0.4, h: H, d: S, material: this._materials.darkCharcoalWall });
            this._addBox(THREE, { id: 'sv_wall_e', x: 100.2, y: 0, z: 50, w: 0.4, h: H, d: S, material: this._materials.darkCharcoalWall });
            this._addBox(THREE, { id: 'sv_wall_n', x: 50, y: 0, z: -0.2, w: S, h: H, d: 0.4, material: this._materials.darkCharcoalWall });
            this._addBox(THREE, { id: 'sv_wall_s', x: 50, y: 0, z: 100.2, w: S, h: H, d: 0.4, material: this._materials.darkCharcoalWall });

            // 1. 中央核心反應冷卻井（Grid [4,4], [5,4], [4,5], [5,5] -> 中心 (50, 50)）
            this._addCylinder(THREE, {
                id: 'sv_liquid_nitrogen_core',
                x: 50.0,
                y: 0,
                z: 50.0,
                radiusTop: 6.0,
                radiusBottom: 6.0,
                h: 7.2,
                radialSegments: 8,
                material: this._materials.cyanHoloGlass,
                kind: 'cooling_column',
                surfaceType: 'glass'
            });
            // 四角直徑 1.2 單位承重柱
            const corePillars = [[42, 42], [58, 42], [42, 58], [58, 58]];
            for (let p = 0; p < corePillars.length; p++) {
                this._addCylinder(THREE, {
                    id: `sv_core_pillar_${p}`,
                    x: corePillars[p][0],
                    y: 0,
                    z: corePillars[p][1],
                    radiusTop: 0.6,
                    radiusBottom: 0.6,
                    h: 7.2,
                    material: this._materials.concrete,
                    surfaceType: 'concrete'
                });
            }

            // 2. 西側與東側主伺服器陣列區（Grid [1~3, 2~7] 與 [6~8, 2~7]）
            const serverCols = [1, 2, 3, 6, 7, 8];
            for (let ci = 0; ci < serverCols.length; ci++) {
                const gx = serverCols[ci];
                for (let gz = 2; gz <= 7; gz++) {
                    const cx = gx * 10.0 + 5.0;
                    const cz = gz * 10.0 + 5.0;
                    const isCutout = (gx === 2 && gz === 3) || (gx === 7 && gz === 6);

                    // 兩排機櫃，間隔 3.8 單位冷通道
                    const rackOffsets = [-2.5, 2.5];
                    for (let r = 0; r < rackOffsets.length; r++) {
                        const rx = cx + rackOffsets[r];
                        if (isCutout) {
                            // 狗洞切角點：半排機櫃 + 維護手推車
                            this._addBox(THREE, { id: `sv_rack_half_${gx}_${gz}_${r}`, x: rx, y: 0, z: cz - 2.0, w: 1.2, h: 2.8, d: 3.6, material: this._materials.serverRack, surfaceType: 'metal' });
                            this._addBox(THREE, { id: `sv_maint_cart_${gx}_${gz}_${r}`, x: rx, y: 0, z: cz + 2.2, w: 0.9, h: 0.95, d: 1.3, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
                        } else {
                            this._addBox(THREE, { id: `sv_rack_${gx}_${gz}_${r}`, x: rx, y: 0, z: cz, w: 1.2, h: 2.8, d: 8.0, material: this._materials.serverRack, surfaceType: 'metal' });
                        }
                    }
                }
            }

            // 3. 二層高空鋼格柵維修天橋網（Y = 3.6）
            this._addBox(THREE, { id: 'sv_catwalk_w', x: 25.0, y: 3.45, z: 50.0, w: 2.4, h: 0.15, d: 80.0, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'sv_catwalk_e', x: 75.0, y: 3.45, z: 50.0, w: 2.4, h: 0.15, d: 80.0, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'sv_catwalk_n', x: 50.0, y: 3.45, z: 25.0, w: 50.0, h: 0.15, d: 2.4, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'sv_catwalk_s', x: 50.0, y: 3.45, z: 75.0, w: 50.0, h: 0.15, d: 2.4, material: this._materials.galvanizedSteel, surfaceType: 'metal' });

            // 四角雙跑鋼梯 [1,1], [8,1], [1,8], [8,8]
            const stairCorners = [[15, 12], [85, 12], [15, 88], [85, 88]];
            for (let sc = 0; sc < stairCorners.length; sc++) {
                const [sx, sz] = stairCorners[sc];
                const dirZ = sz < 50 ? 1 : -1;
                this._addStaircase(THREE, {
                    idPrefix: `sv_corner_stair_${sc}`,
                    startX: sx,
                    startY: 0,
                    startZ: sz,
                    dirX: 0,
                    dirZ: dirZ,
                    width: 2.2,
                    steps: 18,
                    stepRise: 0.2,
                    stepRun: 0.32,
                    material: this._materials.galvanizedSteel
                });
            }

            // 4. 南北出生點 UPS 電池櫃與安檢閘門 + 5. 東西管線暗廊工字鋼柱
            for (let ux = 8; ux <= 92; ux += 14) {
                if (ux >= 40 && ux <= 60) continue;
                this._addBox(THREE, { id: `sv_ups_n_${ux}`, x: ux, y: 0, z: 5.0, w: 2.6, h: 2.1, d: 1.4, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
                this._addBox(THREE, { id: `sv_ups_s_${ux}`, x: ux, y: 0, z: 95.0, w: 2.6, h: 2.1, d: 1.4, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            }
            for (let pz = 15; pz <= 85; pz += 10) {
                this._addBox(THREE, { id: `sv_alley_pillar_w_${pz}`, x: 5.5, y: 0, z: pz, w: 0.6, h: 7.2, d: 0.6, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
                this._addBox(THREE, { id: `sv_alley_pillar_e_${pz}`, x: 94.5, y: 0, z: pz, w: 0.6, h: 7.2, d: 0.6, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
            }

            this.spawnPoints.push(
                { x: 50, y: 0, z: 6, team: 'alpha' },
                { x: 50, y: 0, z: 94, team: 'bravo' }
            );
            this._barrelQueue.push({ x: 38, z: 50 }, { x: 62, z: 50 }, { x: 50, z: 36 }, { x: 50, z: 64 });
            this._pickupQueue.push({ x: 50, z: 32, type: 'armor_plate' }, { x: 50, z: 68, type: 'supply' });
        }

        // ====================================================================
        // 8. 地圖二：【暴雨貨運站：24號高架月台】（120 × 90 單位，12 × 9）
        // ====================================================================

        _buildPier24RainTerminal(THREE) {
            // 1. 中央雙軌貨運火車陣列（Z = 35 第一列，Z = 55 第二列）
            // 第一列：5 節平板車廂（底盤離地 1.2 單位，車底可穿射/潛行）+ 40 呎紅藍貨櫃
            for (let c = 0; c < 5; c++) {
                const cx = 20.0 + c * 20.0;
                // 平板車底盤（Y: 1.2 ~ 1.55）
                this._addBox(THREE, { id: `p24_train1_flatbed_${c}`, x: cx, y: 1.2, z: 35.0, w: 18.0, h: 0.35, d: 3.4, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
                // 輪軸轉向架（留出中間 12m 車底低姿視線縫隙）
                this._addBox(THREE, { id: `p24_train1_bogie_l_${c}`, x: cx - 7.2, y: 0, z: 35.0, w: 2.2, h: 1.2, d: 2.8, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
                this._addBox(THREE, { id: `p24_train1_bogie_r_${c}`, x: cx + 7.2, y: 0, z: 35.0, w: 2.2, h: 1.2, d: 2.8, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
                // 40 呎貨櫃（高 2.6 單位）
                this._addBox(THREE, {
                    id: `p24_train1_container_${c}`,
                    x: cx,
                    y: 1.55,
                    z: 35.0,
                    w: 12.2,
                    h: 2.6,
                    d: 2.6,
                    material: c % 2 === 0 ? this._materials.containerRed : this._materials.containerBlue,
                    surfaceType: 'metal'
                });
            }

            // 第二列（Z = 55，其中 [4,5] 與 [7,5] 為空載平板車廂配登車鐵梯）
            for (let c = 0; c < 5; c++) {
                const cx = 20.0 + c * 20.0;
                this._addBox(THREE, { id: `p24_train2_flatbed_${c}`, x: cx, y: 1.2, z: 55.0, w: 18.0, h: 0.35, d: 3.4, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
                this._addBox(THREE, { id: `p24_train2_bogie_l_${c}`, x: cx - 7.2, y: 0, z: 55.0, w: 2.2, h: 1.2, d: 2.8, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
                this._addBox(THREE, { id: `p24_train2_bogie_r_${c}`, x: cx + 7.2, y: 0, z: 55.0, w: 2.2, h: 1.2, d: 2.8, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
                if (c === 1 || c === 3) {
                    // 空載平板車登車階梯
                    this._addStaircase(THREE, { idPrefix: `p24_flatbed_ladder_${c}`, startX: cx, startY: 0, startZ: 52.0, dirX: 0, dirZ: 1, width: 1.4, steps: 6, stepRise: 0.2, stepRun: 0.25, material: this._materials.galvanizedSteel });
                } else {
                    this._addBox(THREE, {
                        id: `p24_train2_container_${c}`,
                        x: cx,
                        y: 1.55,
                        z: 55.0,
                        w: 12.2,
                        h: 2.6,
                        d: 2.6,
                        material: c % 2 === 0 ? this._materials.containerBlue : this._materials.containerRed,
                        surfaceType: 'metal'
                    });
                }
            }

            // 中央碎石路軌交火帶（Z = 45）混凝土防撞墩與信號燈箱
            for (let bx = 18; bx <= 102; bx += 16) {
                this._addBox(THREE, { id: `p24_track_jersey_${bx}`, x: bx, y: 0, z: 45.0, w: 2.8, h: 1.05, d: 0.85, material: this._materials.concrete, surfaceType: 'concrete' });
            }

            // 2. 北側 1 號有蓋裝卸月台（高 1.2 單位，Z: 0~30）與倉庫
            this._addBox(THREE, { id: 'p24_north_platform_deck', x: 60.0, y: 0, z: 15.0, w: 100.0, h: 1.2, d: 30.0, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'p24_north_canopy_roof', x: 60.0, y: 6.0, z: 24.0, w: 100.0, h: 0.25, d: 12.0, material: this._materials.galvanizedSteel, blocksMovement: false });
            for (let px = 15; px <= 105; px += 10) {
                this._addBox(THREE, { id: `p24_canopy_pillar_${px}`, x: px, y: 1.2, z: 27.5, w: 0.45, h: 4.8, d: 0.45, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
            }
            // 海關倉庫（西側 [1~4, 0~1] 與東側 [7~10, 0~1]）
            this._addBox(THREE, { id: 'p24_warehouse_w', x: 30.0, y: 1.2, z: 10.0, w: 36.0, h: 5.2, d: 16.0, material: this._materials.concreteDark, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'p24_warehouse_e', x: 90.0, y: 1.2, z: 10.0, w: 36.0, h: 5.2, d: 16.0, material: this._materials.concreteDark, surfaceType: 'concrete' });

            // 3. 南側 2 號露天貨櫃堆場與高 14 單位巨型藍色軌道式龍門吊機（[5~6, 6~8]）
            const truckX = [25, 60, 95];
            for (let t = 0; t < truckX.length; t++) {
                this._addBox(THREE, { id: `p24_semi_trailer_${t}`, x: truckX[t], y: 0, z: 65.0, w: 12.0, h: 3.4, d: 2.6, material: this._materials.containerBlue, surfaceType: 'metal' });
            }
            // 雙層交錯貨櫃迷宮（Z: 70~90）
            for (let kx = 20; kx <= 100; kx += 20) {
                this._addBox(THREE, { id: `p24_yard_stack_bot_${kx}`, x: kx, y: 0, z: 78.0, w: 12.2, h: 2.6, d: 2.6, material: this._materials.containerRed, surfaceType: 'metal' });
                if (kx === 40 || kx === 80) {
                    this._addBox(THREE, { id: `p24_yard_stack_top_${kx}`, x: kx, y: 2.6, z: 78.0, w: 12.2, h: 2.6, d: 2.6, material: this._materials.containerBlue, surfaceType: 'metal' });
                }
            }
            // 巨型藍色軌道龍門吊機（高 14.0 單位，[5~6, 6~8]）
            this._addBox(THREE, { id: 'p24_gantry_leg_w', x: 51.0, y: 0, z: 75.0, w: 1.4, h: 14.0, d: 1.4, material: this._materials.containerBlue, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'p24_gantry_leg_e', x: 69.0, y: 0, z: 75.0, w: 1.4, h: 14.0, d: 1.4, material: this._materials.containerBlue, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'p24_gantry_bridge', x: 60.0, y: 12.8, z: 75.0, w: 22.0, h: 1.2, d: 3.2, material: this._materials.containerBlue, surfaceType: 'metal' });

            // 4. 東西碼頭轉運廣場隔離墩
            for (let sz = 15; sz <= 75; sz += 15) {
                this._addBox(THREE, { id: `p24_spawn_bar_w_${sz}`, x: 6.0, y: 0, z: sz, w: 1.2, h: 1.1, d: 3.4, material: this._materials.concrete, surfaceType: 'concrete' });
                this._addBox(THREE, { id: `p24_spawn_bar_e_${sz}`, x: 114.0, y: 0, z: sz, w: 1.2, h: 1.1, d: 3.4, material: this._materials.concrete, surfaceType: 'concrete' });
            }

            this.spawnPoints.push({ x: 5, y: 0, z: 45, team: 'alpha' }, { x: 115, y: 0, z: 45, team: 'bravo' });
            this._barrelQueue.push({ x: 35, z: 45 }, { x: 60, z: 45 }, { x: 85, z: 45 }, { x: 60, z: 24, hintY: 1.2 });
            this._pickupQueue.push({ x: 60, z: 45, type: 'supply' }, { x: 40, z: 55, type: 'armor_plate', hintY: 1.55 });
        }

        // ====================================================================
        // 9. 地圖三：【廢棄電視台演播廳：午夜頻道】（110 × 110 單位，11 × 11）
        // ====================================================================

        _buildMidnightBroadcastStudio(THREE) {
            const S = 110.0;
            const H = 7.2;
            this._addBox(THREE, { id: 'mbs_wall_w', x: -0.2, y: 0, z: 55, w: 0.4, h: H, d: S, material: this._materials.darkCharcoalWall });
            this._addBox(THREE, { id: 'mbs_wall_e', x: 110.2, y: 0, z: 55, w: 0.4, h: H, d: S, material: this._materials.darkCharcoalWall });
            this._addBox(THREE, { id: 'mbs_wall_n', x: 55, y: 0, z: -0.2, w: S, h: H, d: 0.4, material: this._materials.darkCharcoalWall });
            this._addBox(THREE, { id: 'mbs_wall_s', x: 55, y: 0, z: 110.2, w: S, h: H, d: 0.4, material: this._materials.darkCharcoalWall });

            // 1. 中央 1 號主新聞演播廳（Grid [4~6, 4~6] -> X: 40~70, Z: 40~70）
            this._addCylinder(THREE, {
                id: 'mbs_news_anchor_desk',
                x: 55.0,
                y: 0,
                z: 55.0,
                radiusTop: 2.6,
                radiusBottom: 2.4,
                h: 1.1,
                radialSegments: 16,
                material: this._materials.cyanHoloGlass,
                surfaceType: 'glass'
            });
            // 四角重型攝影機搖臂與藍色新聞背景板
            const camCorners = [[45, 45], [65, 45], [45, 65], [65, 65]];
            for (let c = 0; c < camCorners.length; c++) {
                this._addBox(THREE, { id: `mbs_camera_crane_${c}`, x: camCorners[c][0], y: 0, z: camCorners[c][1], w: 1.2, h: 1.5, d: 1.8, material: this._materials.matteBlackSteel, surfaceType: 'metal' });
            }
            // 北側 [5,3] 離地 3.6 單位總導播控制室
            this._addBox(THREE, { id: 'mbs_director_booth_deck', x: 55.0, y: 3.45, z: 35.0, w: 10.0, h: 0.15, d: 6.0, material: this._materials.concreteDark, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'mbs_director_booth_glass', x: 55.0, y: 3.6, z: 38.0, w: 10.0, h: 2.2, d: 0.15, material: this._materials.bulletproofGlass, surfaceType: 'glass' });

            // 2. 外圍四向環形公關走廊（Grid [3, 3~7], [7, 3~7], [3~7, 3], [3~7, 7]）大理石方柱掩體
            const ringPillars = [35, 45, 55, 65, 75];
            for (let rp = 0; rp < ringPillars.length; rp++) {
                const v = ringPillars[rp];
                this._addBox(THREE, { id: `mbs_ring_col_w_${v}`, x: 33.0, y: 0, z: v, w: 0.9, h: 3.6, d: 0.9, material: this._materials.concrete, surfaceType: 'concrete' });
                this._addBox(THREE, { id: `mbs_ring_col_e_${v}`, x: 77.0, y: 0, z: v, w: 0.9, h: 3.6, d: 0.9, material: this._materials.concrete, surfaceType: 'concrete' });
            }

            // 3. 西北與東北新聞編輯室區（12 組十字形工作隔斷，高 1.3 單位）
            const officeZones = [15.0, 95.0];
            for (let oz = 0; oz < officeZones.length; oz++) {
                const baseX = officeZones[oz];
                for (let row = 0; row < 3; row++) {
                    for (let col = 0; col < 2; col++) {
                        const cx = baseX + (col - 0.5) * 10.0;
                        const cz = 10.0 + row * 12.0;
                        this._addBox(THREE, { id: `mbs_cubicle_x_${oz}_${row}_${col}`, x: cx, y: 0, z: cz, w: 4.4, h: 1.3, d: 0.16, material: this._materials.woodCrate, surfaceType: 'wood' });
                        this._addBox(THREE, { id: `mbs_cubicle_z_${oz}_${row}_${col}`, x: cx, y: 0, z: cz, w: 0.16, h: 1.3, d: 4.4, material: this._materials.woodCrate, surfaceType: 'wood' });
                    }
                }
            }

            // 4. 西南化裝間與道具倉庫（Grid [0~2, 6~10]）
            for (let pz = 68; pz <= 100; pz += 8) {
                this._addBox(THREE, { id: `mbs_prop_crate_${pz}`, x: 14.0, y: 0, z: pz, w: 3.2, h: 1.6, d: 2.4, material: this._materials.woodCrate, surfaceType: 'wood' });
            }

            // 5. 東南電梯大廳與安保室（Grid [8~10, 6~10]）
            this._addBox(THREE, { id: 'mbs_reception_desk', x: 92.0, y: 0, z: 75.0, w: 5.4, h: 1.15, d: 1.4, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'mbs_vending_row', x: 102.0, y: 0, z: 85.0, w: 1.2, h: 2.1, d: 4.8, material: this._materials.containerRed, surfaceType: 'metal' });

            // 6. 南北中央出入口大廳雙向樓梯（[3,2] 與 [7,2]）
            this._addStaircase(THREE, { idPrefix: 'mbs_stair_w', startX: 35.0, startY: 0, startZ: 24.0, dirX: 0, dirZ: 1, width: 2.4, steps: 18, stepRise: 0.2, stepRun: 0.3, material: this._materials.concrete });
            this._addStaircase(THREE, { idPrefix: 'mbs_stair_e', startX: 75.0, startY: 0, startZ: 24.0, dirX: 0, dirZ: 1, width: 2.4, steps: 18, stepRise: 0.2, stepRun: 0.3, material: this._materials.concrete });

            this.spawnPoints.push({ x: 55, y: 0, z: 8, team: 'alpha' }, { x: 55, y: 0, z: 102, team: 'bravo' });
            this._barrelQueue.push({ x: 48, z: 55 }, { x: 62, z: 55 }, { x: 20, z: 85 }, { x: 90, z: 85 });
            this._pickupQueue.push({ x: 55, z: 52, type: 'medkit' }, { x: 55, z: 35, type: 'armor_plate', hintY: 3.6 });
        }

        // ====================================================================
        // 10. 地圖四：【沙漠前線雷達哨站：孤狼陣地】（130 × 130 單位，13 × 13）
        // ====================================================================

        _buildOutpostLoneWolf(THREE) {
            const S = 130.0;

            // 1. 中央雙層雷達控制主樓（Grid [5~7, 5~7] -> X: 50~80, Z: 50~80，中心 (65, 65)）
            // 一樓（Y = 0 ~ 3.6）四向防爆門洞牆體
            this._addBox(THREE, { id: 'olw_hq_f1_nw', x: 55.5, y: 0, z: 51.0, w: 9.0, h: 3.6, d: 0.5, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_hq_f1_ne', x: 74.5, y: 0, z: 51.0, w: 9.0, h: 3.6, d: 0.5, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_hq_f1_sw', x: 55.5, y: 0, z: 79.0, w: 9.0, h: 3.6, d: 0.5, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_hq_f1_se', x: 74.5, y: 0, z: 79.0, w: 9.0, h: 3.6, d: 0.5, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_hq_f1_w', x: 51.0, y: 0, z: 65.0, w: 0.5, h: 3.6, d: 22.0, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_hq_f1_e', x: 79.0, y: 0, z: 65.0, w: 0.5, h: 3.6, d: 22.0, material: this._materials.concrete, surfaceType: 'concrete' });

            // 二樓樓板（Y = 3.6）與屋頂樓板（Y = 7.2）
            this._addBox(THREE, { id: 'olw_hq_floor2_slab', x: 65.0, y: 3.4, z: 65.0, w: 28.0, h: 0.2, d: 28.0, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_hq_roof_slab', x: 65.0, y: 7.0, z: 65.0, w: 28.0, h: 0.2, d: 28.0, material: this._materials.concrete, surfaceType: 'concrete' });

            // 屋頂 1.2 單位高混凝土女兒牆 & 中央直徑 10 單位、總高 16 單位白色球形雷達天線罩
            this._addBox(THREE, { id: 'olw_parapet_n', x: 65.0, y: 7.2, z: 51.2, w: 28.0, h: 1.2, d: 0.4, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_parapet_s', x: 65.0, y: 7.2, z: 78.8, w: 28.0, h: 1.2, d: 0.4, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_parapet_w', x: 51.2, y: 7.2, z: 65.0, w: 0.4, h: 1.2, d: 28.0, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_parapet_e', x: 78.8, y: 7.2, z: 65.0, w: 0.4, h: 1.2, d: 28.0, material: this._materials.concrete, surfaceType: 'concrete' });

            // 雷達底座與白色球形天線罩（Y: 7.2 ~ 16.0）
            this._addCylinder(THREE, { id: 'olw_radar_pedestal', x: 65.0, y: 7.2, z: 65.0, radiusTop: 4.6, radiusBottom: 5.0, h: 2.2, material: this._materials.concreteDark, surfaceType: 'concrete' });
            const domeGeo = new THREE.SphereGeometry(5.0, 24, 18);
            this._disposables.push(domeGeo);
            const domeMesh = new THREE.Mesh(domeGeo, this._materials.whiteRadarDome);
            domeMesh.name = 'olw_white_radome';
            domeMesh.position.set(65.0, 12.2, 65.0);
            domeMesh.castShadow = true;
            this.rootGroup.add(domeMesh);

            // 樓梯連通一、二樓與屋頂
            this._addStaircase(THREE, { idPrefix: 'olw_stair_f1_f2', startX: 56.0, startY: 0, startZ: 60.0, dirX: 0, dirZ: 1, width: 2.0, steps: 18, stepRise: 0.2, stepRun: 0.3, material: this._materials.galvanizedSteel });
            this._addStaircase(THREE, { idPrefix: 'olw_stair_f2_roof', startX: 74.0, startY: 3.6, startZ: 60.0, dirX: 0, dirZ: 1, width: 2.0, steps: 18, stepRise: 0.2, stepRun: 0.3, material: this._materials.galvanizedSteel });

            // 2. 四向開闊巡邏車道預製混凝土 T 型防爆牆（高 2.4 單位）、沙包掩體與沙漠裝甲吉普車
            const tWallCoords = [
                [42, 42, 0], [88, 42, 0], [42, 88, 0], [88, 88, 0],
                [38, 65, Math.PI * 0.5], [92, 65, Math.PI * 0.5]
            ];
            for (let tw = 0; tw < tWallCoords.length; tw++) {
                const [tx, tz, rot] = tWallCoords[tw];
                this._addBox(THREE, { id: `olw_twall_${tw}`, x: tx, y: 0, z: tz, w: 6.0, h: 2.4, d: 0.65, rotY: rot, material: this._materials.concrete, surfaceType: 'concrete' });
            }
            this._addBox(THREE, { id: 'olw_wrecked_humvee', x: 44.0, y: 0, z: 54.0, w: 2.4, h: 1.85, d: 4.8, rotY: 0.35, material: this._materials.desertCamo, surfaceType: 'metal' });

            // 3. 西北裝甲車維修車間（Grid [0~2, 0~3]）
            this._addBox(THREE, { id: 'olw_garage_roof', x: 15.0, y: 5.7, z: 20.0, w: 24.0, h: 0.3, d: 30.0, material: this._materials.galvanizedSteel, blocksMovement: false });
            this._addBox(THREE, { id: 'olw_apc_chassis', x: 15.0, y: 0.6, z: 20.0, w: 3.2, h: 1.6, d: 6.8, material: this._materials.oliveMilitary, surfaceType: 'metal' });

            // 4. 東北野戰軍營與 3 座橄欖綠帆布帳篷（Grid [10~12, 0~3]）
            for (let tent = 0; tent < 3; tent++) {
                const tz = 12.0 + tent * 10.0;
                this._addBox(THREE, { id: `olw_army_tent_${tent}`, x: 112.0, y: 0, z: tz, w: 12.0, h: 3.2, d: 7.5, material: this._materials.oliveMilitary, surfaceType: 'wood' });
            }

            // 5. 西南彈藥庫與柴油發電機組（Grid [0~2, 9~12]）
            this._addBox(THREE, { id: 'olw_berm_n', x: 16.0, y: 0, z: 94.0, w: 22.0, h: 2.8, d: 1.4, material: this._materials.sandbag, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_berm_e', x: 26.5, y: 0, z: 108.0, w: 1.4, h: 2.8, d: 26.0, material: this._materials.sandbag, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_diesel_gen_1', x: 14.0, y: 0, z: 104.0, w: 2.6, h: 2.1, d: 4.8, material: this._materials.oliveMilitary, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'olw_diesel_gen_2', x: 20.0, y: 0, z: 104.0, w: 2.6, h: 2.1, d: 4.8, material: this._materials.oliveMilitary, surfaceType: 'metal' });

            // 6. 東南直升機起降坪（24 × 24 單位，「H」標誌 + 油罐車，Grid [10~12, 9~12]）
            this._addBox(THREE, { id: 'olw_helipad_pad', x: 112.0, y: 0.01, z: 112.0, w: 24.0, h: 0.04, d: 24.0, material: this._materials.helipadMat, blocksMovement: false, blocksBullets: false });
            this._addCylinder(THREE, { id: 'olw_fuel_tanker', x: 96.0, y: 0, z: 116.0, radiusTop: 1.35, radiusBottom: 1.35, h: 7.5, material: this._materials.desertCamo, surfaceType: 'metal' });

            // 7. 外圍基地高 3.6 單位預製混凝土圍牆與南北軍事檢查站哨塔
            this._addBox(THREE, { id: 'olw_perim_w', x: 1.0, y: 0, z: 65.0, w: 0.4, h: 3.6, d: S - 2, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_perim_e', x: 129.0, y: 0, z: 65.0, w: 0.4, h: 3.6, d: S - 2, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_perim_n_w', x: 30.0, y: 0, z: 1.0, w: 58.0, h: 3.6, d: 0.4, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_perim_n_e', x: 100.0, y: 0, z: 1.0, w: 58.0, h: 3.6, d: 0.4, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_perim_s_w', x: 30.0, y: 0, z: 129.0, w: 58.0, h: 3.6, d: 0.4, material: this._materials.concrete, surfaceType: 'concrete' });
            this._addBox(THREE, { id: 'olw_perim_s_e', x: 100.0, y: 0, z: 129.0, w: 58.0, h: 3.6, d: 0.4, material: this._materials.concrete, surfaceType: 'concrete' });

            // 北側 [6,0] 與南側 [6,12] 雙層鋼結構瞭望哨塔
            this._addBox(THREE, { id: 'olw_watchtower_n', x: 65.0, y: 3.6, z: 4.5, w: 4.0, h: 0.2, d: 4.0, material: this._materials.galvanizedSteel, surfaceType: 'metal' });
            this._addBox(THREE, { id: 'olw_watchtower_s', x: 65.0, y: 3.6, z: 125.5, w: 4.0, h: 0.2, d: 4.0, material: this._materials.galvanizedSteel, surfaceType: 'metal' });

            this.spawnPoints.push({ x: 65, y: 0, z: 6, team: 'alpha' }, { x: 65, y: 0, z: 124, team: 'bravo' });
            this._barrelQueue.push({ x: 18, z: 100 }, { x: 96, z: 110 }, { x: 46, z: 46 }, { x: 84, z: 84 });
            this._pickupQueue.push({ x: 65, z: 65, type: 'supply' }, { x: 65, z: 74, type: 'armor_plate', hintY: 7.2 });
        }

        // ====================================================================
        // 11. 靶場互動標靶與高爆油桶系統
        // ====================================================================

        spawnBarrels() {
            const THREE = global.THREE;
            if (!THREE || !this.rootGroup) return;

            for (let i = 0; i < this.barrels.length; i++) {
                const b = this.barrels[i];
                if (b.group && b.group.parent) b.group.parent.remove(b.group);
                if (this.physics && b.colliderId && typeof this.physics.removeColliderById === 'function') {
                    this.physics.removeColliderById(b.colliderId);
                }
            }
            this.barrels = [];
            this._movingTargets = [];
            this._flipSteelTargets = [];

            if (this.currentMapId === MAP_IDS.BLACK_OPS_RANGE) {
                this._spawnBlackOpsRangeTargets(THREE);
            } else {
                const defs = (this._barrelQueue || []).map((item, idx) => ({
                    id: 'barrel_' + (idx + 1),
                    x: item.x,
                    z: item.z,
                    hintY: item.hintY || 0,
                    hp: 35,
                    radius: 8.5,
                    maxDamage: 220
                }));
                this._spawnExplosiveBarrelList(THREE, defs);
            }

            this._updateWorldCounters();
        }

        _spawnBlackOpsRangeTargets(THREE) {
            const enemyMat = new THREE.MeshStandardMaterial({
                map: this._sharedTextures.enemyTarget,
                roughness: 0.82,
                metalness: 0.04,
                side: THREE.DoubleSide
            });
            const hostageMat = new THREE.MeshStandardMaterial({
                map: this._sharedTextures.hostageTarget,
                roughness: 0.82,
                metalness: 0.04,
                side: THREE.DoubleSide
            });
            const steelMat = this._materials.matteBlackSteel;
            this._disposables.push(enemyMat, hostageMat);

            const paperGeo = new THREE.BoxGeometry(0.66, 1.34, 0.03);
            const steelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.06, 20);
            steelGeo.rotateX(Math.PI * 0.5);
            this._disposables.push(paperGeo, steelGeo);

            let seq = 0;

            // 1. 西側主射擊長廊：4 條滑軌移動人形戰術靶紙
            for (let lane = 0; lane < RANGE_LANE_X.length; lane++) {
                const lx = RANGE_LANE_X[lane];
                const tz = RANGE_RAIL_TARGET_Z[lane];
                const id = 'bor_rail_paper_' + (seq++);

                const group = new THREE.Group();
                group.name = id;
                group.position.set(lx, 2.2, tz);

                const mesh = new THREE.Mesh(paperGeo, enemyMat);
                mesh.castShadow = true;
                group.add(mesh);
                this.rootGroup.add(group);

                const entry = {
                    id: id,
                    kind: 'paper_target',
                    hp: 999999,
                    maxHp: 999999,
                    radius: 4.0,
                    maxDamage: 0,
                    hitRadius: 0.52,
                    exploded: false,
                    position: { x: lx, y: 2.2, z: tz },
                    colliderId: '',
                    group: group
                };
                this.barrels.push(entry);
                this._movingTargets.push({ entry, axis: 'z', base: tz, amp: 4.5, speed: 0.9 + lane * 0.25, phase: lane });
            }

            // 2. 地面電動翻轉黑色抗彈鋼板人形靶：[0,3]（25m -> X=5, Z=40）與 [1,5]（45m -> X=15, Z=60）
            const flipCoords = [
                { x: 5.0, z: 40.0, id: 'bor_flip_steel_25m' },
                { x: 15.0, z: 60.0, id: 'bor_flip_steel_45m' }
            ];
            for (let f = 0; f < flipCoords.length; f++) {
                const fc = flipCoords[f];
                const group = new THREE.Group();
                group.name = fc.id;
                group.position.set(fc.x, 0.72, fc.z);

                const plate = new THREE.Mesh(steelGeo, steelMat);
                plate.castShadow = true;
                group.add(plate);
                this.rootGroup.add(group);

                const entry = {
                    id: fc.id,
                    kind: 'steel_target',
                    hp: 999999,
                    maxHp: 999999,
                    radius: 4.0,
                    maxDamage: 0,
                    hitRadius: 0.45,
                    exploded: false,
                    position: { x: fc.x, y: 0.72, z: fc.z },
                    colliderId: '',
                    group: group
                };
                this.barrels.push(entry);
                this._flipSteelTargets.push({ entry, downTimer: 0 });
            }

            // 3. CQB 室內近戰模擬屋標靶：玄關彈出敵人靶、客廳並排「舉雙手人質靶」與「半遮蔽持槍敵人靶」、辦公區軌道靶
            const cqbTargets = [
                { id: 'kh_entry_popup_enemy', x: 37.5, y: 1.0, z: 48.0, isHostage: false, moveAxis: null },
                { id: 'kh_living_hostage', x: 35.8, y: 1.0, z: 32.0, isHostage: true, moveAxis: null },
                { id: 'kh_living_semi_cover_enemy', x: 36.7, y: 1.0, z: 31.7, isHostage: false, moveAxis: null },
                { id: 'kh_office_rail_enemy_1', x: 38.0, y: 1.1, z: 12.0, isHostage: false, moveAxis: 'x' },
                { id: 'kh_office_rail_enemy_2', x: 46.0, y: 1.1, z: 16.0, isHostage: false, moveAxis: 'x' }
            ];

            for (let c = 0; c < cqbTargets.length; c++) {
                const ct = cqbTargets[c];
                const group = new THREE.Group();
                group.name = ct.id;
                group.position.set(ct.x, ct.y, ct.z);

                const mesh = new THREE.Mesh(paperGeo, ct.isHostage ? hostageMat : enemyMat);
                mesh.castShadow = true;
                group.add(mesh);
                this.rootGroup.add(group);

                const entry = {
                    id: ct.id,
                    kind: ct.isHostage ? 'hostage_target' : 'paper_target',
                    hp: 999999,
                    maxHp: 999999,
                    radius: 4.0,
                    maxDamage: 0,
                    hitRadius: 0.48,
                    exploded: false,
                    position: { x: ct.x, y: ct.y, z: ct.z },
                    colliderId: '',
                    group: group
                };
                this.barrels.push(entry);
                if (ct.moveAxis === 'x') {
                    this._movingTargets.push({ entry, axis: 'x', base: ct.x, amp: 2.8, speed: 1.3, phase: c });
                }
            }
        }

        _spawnExplosiveBarrelList(THREE, barrelDefs) {
            const barrelMat = new THREE.MeshStandardMaterial({ color: 0xb82929, roughness: 0.42, metalness: 0.65 });
            const capMat = new THREE.MeshStandardMaterial({ color: 0x22262b, roughness: 0.35, metalness: 0.85 });
            this._disposables.push(barrelMat, capMat);

            const cylGeo = new THREE.CylinderGeometry(BARREL_RADIUS, BARREL_RADIUS, BARREL_HEIGHT, 16);
            this._disposables.push(cylGeo);

            for (let i = 0; i < barrelDefs.length; i++) {
                const def = barrelDefs[i];
                const baseY = def.hintY || 0;

                const group = new THREE.Group();
                group.name = def.id;
                group.position.set(def.x, baseY, def.z);

                const cylMesh = new THREE.Mesh(cylGeo, barrelMat);
                cylMesh.position.set(0, BARREL_HEIGHT * 0.5, 0);
                cylMesh.castShadow = true;
                group.add(cylMesh);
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

        // ====================================================================
        // 12. 碰撞查詢、射線偵測、受擊翻轉與更新循環
        // ====================================================================

        _registerStaticColliders() {
            if (!this.physics || typeof this.physics.addBoxCollider !== 'function') return;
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
            const r = typeof radius === 'number' && radius > 0 ? radius : 12.0;
            return this.spatialGrid.queryAABB(x - r, z - r, x + r, z + r);
        }

        getColliders() { return this.props; }
        getObstacles() { return this.props; }
        getCovers() { return this.props; }
        getBarrels() { return this.barrels; }
        getExplosives() { return this.barrels; }

        getActiveExplosives() {
            return this.barrels.filter((b) => !b.exploded);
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

        damageBarrel(barrelOrId, damageAmount) {
            const barrel = typeof barrelOrId === 'string'
                ? this.barrels.find((item) => item.id === barrelOrId)
                : barrelOrId;
            if (!barrel || barrel.exploded) return false;

            // 靶場標靶受擊互動
            if (this.currentMapId === MAP_IDS.BLACK_OPS_RANGE) {
                if (barrel.kind === 'steel_target') {
                    // 電動翻轉抗彈鋼板受擊倒下，2.2 秒後自動電動復位
                    const flipRec = this._flipSteelTargets.find((f) => f.entry === barrel);
                    if (flipRec) flipRec.downTimer = 2.2;
                    if (barrel.group) barrel.group.rotation.x = Math.PI * 0.48;
                } else if (barrel.group) {
                    barrel.group.rotation.x = 0.28;
                    barrel.group.rotation.z = (Math.random() - 0.5) * 0.14;
                }
                return false;
            }

            const dmg = typeof damageAmount === 'number' && damageAmount > 0 ? damageAmount : 25;
            barrel.hp -= dmg;
            if (barrel.group) {
                barrel.group.rotation.z = (Math.random() - 0.5) * 0.14;
            }
            if (barrel.hp <= 0) {
                this.detonateBarrel(barrel);
                return true;
            }
            return false;
        }

        detonateBarrel(barrelOrId) {
            if (this.currentMapId === MAP_IDS.BLACK_OPS_RANGE) return;
            const barrel = typeof barrelOrId === 'string'
                ? this.barrels.find((item) => item.id === barrelOrId)
                : barrelOrId;
            if (!barrel || barrel.exploded) return;

            barrel.exploded = true;
            barrel.hp = 0;
            if (barrel.group && barrel.group.parent) barrel.group.parent.remove(barrel.group);
            if (this.physics && barrel.colliderId && typeof this.physics.removeColliderById === 'function') {
                this.physics.removeColliderById(barrel.colliderId);
            }

            const boomPos = { x: barrel.position.x, y: barrel.position.y + 0.2, z: barrel.position.z };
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
                }
            }
        }

        _applyExplosionToBarrels(origin, radius, maxDamage, sourceTag) {
            for (let i = 0; i < this.barrels.length; i++) {
                const b = this.barrels[i];
                if (b.exploded || b.kind !== 'explosive_barrel') continue;
                const dist = Math.hypot(b.position.x - origin.x, b.position.y - origin.y, b.position.z - origin.z);
                if (dist < 0.2 && sourceTag === 'barrel') continue;
                if (dist < radius) {
                    const falloff = 1 - dist / radius;
                    this.damageBarrel(b, (maxDamage || 200) * (0.35 + 0.65 * falloff));
                }
            }
        }

        spawnInitialPickups() {
            this.clearPickups();
            const queue = this._pickupQueue || [];
            for (let i = 0; i < queue.length; i++) {
                const item = queue[i];
                this.spawnPickup(item.x, item.z, {
                    id: 'map_pickup_' + (i + 1),
                    type: item.type || 'supply',
                    ammoRatio: 0.5,
                    plates: 2,
                    healAmount: 35,
                    ttl: 999999,
                    hintY: item.hintY || 0
                });
            }
        }

        spawnPickup(x, z, opts) {
            const THREE = global.THREE;
            if (!THREE || !this.rootGroup) return null;
            const spec = opts || {};
            const baseY = (spec.hintY || 0) + 0.24;
            const colorHex = spec.type === 'armor_plate' ? 0x29b6f6 : (spec.type === 'medkit' ? 0x66bb6a : 0xffb74d);

            const geo = new THREE.BoxGeometry(0.46, 0.24, 0.36);
            const mat = new THREE.MeshStandardMaterial({
                color: colorHex,
                emissive: colorHex,
                emissiveIntensity: 0.25,
                roughness: 0.4,
                metalness: 0.35
            });
            this._disposables.push(geo, mat);

            const mesh = new THREE.Mesh(geo, mat);
            mesh.name = spec.id || ('pickup_' + (this._nextPickupSeq++));
            mesh.position.set(x, baseY, z);
            mesh.castShadow = true;
            this.rootGroup.add(mesh);

            const pickup = {
                id: mesh.name,
                type: spec.type || 'supply',
                position: { x, y: baseY, z },
                baseY: baseY,
                ammoRatio: spec.ammoRatio || 0.4,
                plates: spec.plates || 1,
                healAmount: spec.healAmount || 25,
                ttl: spec.ttl || 40,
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
            this._elapsedTime += dt;

            // 旋轉警示燈動畫
            for (let b = 0; b < this._warningBeacons.length; b++) {
                if (this._warningBeacons[b]) {
                    this._warningBeacons[b].rotation.y += 3.2 * dt;
                }
            }

            // 靶場電動滑軌標靶 & 地面翻轉抗彈鋼靶動態更新
            if (this.currentMapId === MAP_IDS.BLACK_OPS_RANGE) {
                for (let m = 0; m < this._movingTargets.length; m++) {
                    const mt = this._movingTargets[m];
                    const offset = Math.sin(this._elapsedTime * mt.speed + mt.phase) * mt.amp;
                    if (mt.axis === 'z') {
                        mt.entry.position.z = mt.base + offset;
                    } else {
                        mt.entry.position.x = mt.base + offset;
                    }
                    if (mt.entry.group) {
                        mt.entry.group.position.set(mt.entry.position.x, mt.entry.position.y, mt.entry.position.z);
                        mt.entry.group.rotation.x *= Math.exp(-8.0 * dt);
                        mt.entry.group.rotation.z *= Math.exp(-8.0 * dt);
                    }
                }

                for (let f = 0; f < this._flipSteelTargets.length; f++) {
                    const ft = this._flipSteelTargets[f];
                    if (ft.downTimer > 0) {
                        ft.downTimer -= dt;
                        if (ft.downTimer <= 0 && ft.entry.group) {
                            ft.entry.group.rotation.x = 0;
                        }
                    }
                }
            }

            // 戰術補給箱旋轉與拾取檢測
            let changed = false;
            for (let i = this.pickups.length - 1; i >= 0; i--) {
                const p = this.pickups[i];
                p.age += dt;
                if (p.age >= p.ttl || p.collected) {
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
            if (changed) this._updateWorldCounters();
        }

        _bindEvents() {
            if (!EventBus || !Events) return;
            if (Events.GAME_RESET) {
                this._unsubscribers.push(EventBus.on(Events.GAME_RESET, () => this.setMap(this._resolveMapId(null))));
            }
            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(EventBus.on(Events.STATE_CHANGED, (payload) => {
                    if (!payload) return;
                    if (payload.path === 'world.mapId' || payload.path === 'match.isFiringRange') {
                        const nextId = this._resolveMapId(null);
                        if (nextId !== this.currentMapId) this.setMap(nextId);
                    }
                }));
            }
            if (Events.EXPLOSION_TRIGGERED) {
                this._unsubscribers.push(EventBus.on(Events.EXPLOSION_TRIGGERED, (payload) => {
                    if (!payload || !payload.position || this.currentMapId === MAP_IDS.BLACK_OPS_RANGE) return;
                    this._applyExplosionToBarrels(payload.position, payload.radius || 8.5, payload.maxDamage || 220, payload.source);
                }));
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
            this._movingTargets = [];
            this._flipSteelTargets = [];
            this._warningBeacons = [];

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
    // 13. 實例化與模組註冊匯出
    // ========================================================================

    const mapPropsCoversInstance = new MapPropsCovers();

    const moduleExport = {
        MapPropsCoversClass: MapPropsCovers,
        SpatialCoverGrid: SpatialCoverGrid,
        instance: mapPropsCoversInstance,
        MAP_IDS: MAP_IDS,
        MAP_SPECS: MAP_SPECS,
        RANGE_LANE_X: RANGE_LANE_X,
        RANGE_RAIL_TARGET_Z: RANGE_RAIL_TARGET_Z
    };

    TacticalWarfare.MapPropsCovers = mapPropsCoversInstance;
    TacticalWarfare.MapPropsCovers.MAP_IDS = MAP_IDS;
    TacticalWarfare.MapPropsCovers.MAP_SPECS = MAP_SPECS;
    TacticalWarfare.registerModule('11_map_props_covers', moduleExport);
})(window);
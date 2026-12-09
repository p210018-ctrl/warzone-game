/**
 * ============================================================================
 * 10_map_buildings.js
 * 戰術靶場與多人競技小地圖建築系統（對齊 09_map_terrain_ground.js）
 * ============================================================================
 * 職責與架構：
 * 1. 完整保留五大戰術訓練場與多人競技小地圖（與 09_map_terrain_ground.js 100% 對齊）：
 *    - firing_range (black_ops_tactical_range) : 60 × 80  (6 × 8 網格) 【黑色行動戰術評估靶場】
 *    - zero_degree_server_vault                : 100 × 100 (10 × 10 網格)【極地數據中心：零度伺服器機房】
 *    - pier_24_rain_terminal                   : 120 × 90  (12 × 9 網格) 【暴雨貨運站：24號高架月台】
 *    - midnight_broadcast_studio               : 110 × 110 (11 × 11 網格)【廢棄電視台演播廳：午夜頻道】
 *    - outpost_lone_wolf                       : 130 × 130 (13 × 13 網格)【沙漠前線雷達哨站：孤狼陣地】
 * 2. 完整保留經典殘破街道（warzone_ruined_street_legacy）向後相容地圖
 * 3. 已移除 2000 × 2000 七大都會大地圖（warzone_industrial_2000）及其相關建築與地形模組
 * ============================================================================
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('10_map_buildings.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    // ========================================================================
    // 1. 常數、四大建築工程模數與 2000 × 2000 固定座標系定義
    // ========================================================================

    const RANGE_DIMENSIONS = Object.freeze({
        halfWidth: 11.5,
        wallHeight: 6.2,
        frontZ: 14.0,
        backZ: -44.0
    });

    const SHOOTING_LANES_X = Object.freeze([-6.6, -2.2, 2.2, 6.6]);


    const SPATIAL_CELL_SIZE = 50.0;
    // 保留舊版殘破街道配置表（向後相容）
    const WARZONE_STREET_BUILDINGS = Object.freeze([
        { id: 'ruin_west_front_block', kind: 'ruined_building', x: -13.5, z: 14.0, width: 8.5, height: 6.8, depth: 10.5, rotationY: 0.04, color: 0x4c5157, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'ruin_west_mid_wall', kind: 'broken_wall', x: -11.2, z: 0.5, width: 2.2, height: 3.1, depth: 8.4, rotationY: -0.05, color: 0x565c63, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'ruin_west_north_tower', kind: 'ruined_building', x: -14.5, z: -16.5, width: 9.2, height: 8.2, depth: 11.0, rotationY: -0.03, color: 0x43484e, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'ruin_east_front_block', kind: 'ruined_building', x: 13.5, z: 13.0, width: 8.5, height: 7.4, depth: 10.0, rotationY: -0.04, color: 0x484d53, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'ruin_east_mid_bunker', kind: 'ruined_building', x: 12.6, z: -1.5, width: 6.8, height: 4.3, depth: 7.8, rotationY: 0.06, color: 0x525860, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'ruin_east_north_block', kind: 'ruined_building', x: 14.2, z: -17.5, width: 9.0, height: 6.5, depth: 10.5, rotationY: 0.03, color: 0x454a50, surfaceType: 'concrete', hasRebar: true, damagedTop: true },
        { id: 'street_barrier_south', kind: 'barricade', x: -2.6, z: 9.5, width: 4.2, height: 1.25, depth: 1.15, rotationY: 0.14, color: 0x5d636b, surfaceType: 'concrete', hasRebar: false, damagedTop: true },
        { id: 'street_barrier_center_east', kind: 'barricade', x: 4.4, z: -2.0, width: 4.6, height: 1.3, depth: 1.2, rotationY: -0.22, color: 0x535961, surfaceType: 'concrete', hasRebar: false, damagedTop: true }
    ]);

    // ========================================================================
    // 2. 確定性數學與 AABB 幾何工具
    // ========================================================================

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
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

    // 確定性 2D 雜湊 [0, 1)，保證每次重建建築佈局完全相同
    function hash2D(ix, iz, seed) {
        const s = seed || 0;
        let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(s, 1442695041);
        n = (n ^ (n >>> 13)) >>> 0;
        n = Math.imul(n, 1274126177) >>> 0;
        return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    }

    function computeRotatedAABB(x, baseY, z, width, height, depth, rotY, rotX) {
        const hw = width * 0.5;
        const hd = depth * 0.5;
        const cy = Math.abs(Math.cos(rotY || 0));
        const sy = Math.abs(Math.sin(rotY || 0));
        const extentX = hw * cy + hd * sy;
        const extentZ = hw * sy + hd * cy;

        let minY = baseY;
        let maxY = baseY + height;
        if (rotX && Math.abs(rotX) > 1e-4) {
            const halfSpanY = (height * Math.abs(Math.cos(rotX)) + depth * Math.abs(Math.sin(rotX))) * 0.5;
            const centerY = baseY + height * 0.5;
            minY = centerY - halfSpanY;
            maxY = centerY + halfSpanY;
        }

        return {
            minX: x - extentX,
            maxX: x + extentX,
            minY: minY,
            maxY: maxY,
            minZ: z - extentZ,
            maxZ: z + extentZ
        };
    }

    // ========================================================================
    // 3. 程式化 PBR 建築貼圖工廠
    // ========================================================================

    function finalizeCanvasTexture(THREE, canvas, repeatX, repeatY, isSRGB, disposables) {
        const tex = new THREE.CanvasTexture(canvas);
        if (isSRGB && THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX || 1, repeatY || 1);
        tex.anisotropy = 8;
        tex.needsUpdate = true;
        disposables.push(tex);
        return tex;
    }

    function createConcretePBRTextures(THREE, disposables, repeatX, repeatY) {
        const size = 256;
        const diffCanvas = document.createElement('canvas');
        diffCanvas.width = size;
        diffCanvas.height = size;
        const dCtx = diffCanvas.getContext('2d');

        const bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = size;
        bumpCanvas.height = size;
        const bCtx = bumpCanvas.getContext('2d');

        dCtx.fillStyle = '#8b9199';
        dCtx.fillRect(0, 0, size, size);
        bCtx.fillStyle = '#808080';
        bCtx.fillRect(0, 0, size, size);

        // 預製混凝土模數接縫與模板孔洞
        dCtx.strokeStyle = 'rgba(42, 46, 52, 0.45)';
        dCtx.lineWidth = 2;
        bCtx.strokeStyle = '#383838';
        bCtx.lineWidth = 2;
        for (let g = 0; g <= size; g += 64) {
            dCtx.beginPath(); dCtx.moveTo(g, 0); dCtx.lineTo(g, size); dCtx.stroke();
            dCtx.beginPath(); dCtx.moveTo(0, g); dCtx.lineTo(size, g); dCtx.stroke();
            bCtx.beginPath(); bCtx.moveTo(g, 0); bCtx.lineTo(g, size); bCtx.stroke();
            bCtx.beginPath(); bCtx.moveTo(0, g); bCtx.lineTo(size, g); bCtx.stroke();
        }

        for (let i = 0; i < 1600; i++) {
            const x = (i * 73) % size;
            const y = (i * 137) % size;
            const light = i % 3 === 0;
            dCtx.fillStyle = light ? 'rgba(215,220,226,0.09)' : 'rgba(30,34,38,0.11)';
            dCtx.fillRect(x, y, 2, 2);
            bCtx.fillStyle = light ? 'rgba(210,210,210,0.15)' : 'rgba(50,50,50,0.15)';
            bCtx.fillRect(x, y, 2, 2);
        }

        return {
            map: finalizeCanvasTexture(THREE, diffCanvas, repeatX, repeatY, true, disposables),
            bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, repeatX, repeatY, false, disposables)
        };
    }

    function createCorrugatedMetalPBRTextures(THREE, disposables) {
        const size = 256;
        const diffCanvas = document.createElement('canvas');
        diffCanvas.width = size;
        diffCanvas.height = size;
        const dCtx = diffCanvas.getContext('2d');

        const bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = size;
        bumpCanvas.height = size;
        const bCtx = bumpCanvas.getContext('2d');

        for (let x = 0; x < size; x++) {
            const wave = Math.sin((x / size) * Math.PI * 32);
            const shade = Math.round(135 + wave * 34);
            dCtx.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
            dCtx.fillRect(x, 0, 1, size);

            const bump = Math.round(128 + wave * 96);
            bCtx.fillStyle = `rgb(${bump},${bump},${bump})`;
            bCtx.fillRect(x, 0, 1, size);
        }

        return {
            map: finalizeCanvasTexture(THREE, diffCanvas, 2, 1, true, disposables),
            bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, 2, 1, false, disposables)
        };
    }

    function createHelipadTexture(THREE, disposables) {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        ctx.fillStyle = '#2a3038';
        ctx.fillRect(0, 0, size, size);

        // 外圍黃色警戒環
        ctx.strokeStyle = '#e0a928';
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.arc(size * 0.5, size * 0.5, size * 0.41, 0, Math.PI * 2);
        ctx.stroke();

        // 中央白色 H 標線
        ctx.fillStyle = '#e8edf2';
        ctx.fillRect(size * 0.34, size * 0.26, 18, size * 0.48);
        ctx.fillRect(size * 0.66 - 18, size * 0.26, 18, size * 0.48);
        ctx.fillRect(size * 0.34, size * 0.46, size * 0.32, 18);

        return finalizeCanvasTexture(THREE, canvas, 1, 1, true, disposables);
    }

    function createAcousticFoamTexture(THREE, disposables) {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#242930';
        ctx.fillRect(0, 0, size, size);
        ctx.strokeStyle = '#14171c';
        ctx.lineWidth = 2;
        for (let i = 0; i <= size; i += 16) {
            ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
        }
        return finalizeCanvasTexture(THREE, canvas, 8, 4, true, disposables);
    }

    function createIndustrialWallTexture(THREE, disposables) {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#4e555e';
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = '#d49b27';
        ctx.fillRect(0, size - 28, size, 14);
        ctx.fillStyle = '#1b1e22';
        for (let x = 0; x < size; x += 32) {
            ctx.fillRect(x, size - 28, 16, 14);
        }
        return finalizeCanvasTexture(THREE, canvas, 6, 2, true, disposables);
    }
    // ========================================================================

    class SpatialColliderGrid {
        constructor(cellSize) {
            this.cellSize = cellSize || 50.0;
            this.cells = new Map();
            this.items = [];
        }

        clear() {
            this.cells.clear();
            this.items = [];
        }

        insert(entry) {
            this.items.push(entry);
            const aabb = entry.aabb;
            const minCx = Math.floor(aabb.minX / this.cellSize);
            const maxCx = Math.floor(aabb.maxX / this.cellSize);
            const minCz = Math.floor(aabb.minZ / this.cellSize);
            const maxCz = Math.floor(aabb.maxZ / this.cellSize);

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
            const minCx = Math.floor(minX / this.cellSize);
            const maxCx = Math.floor(maxX / this.cellSize);
            const minCz = Math.floor(minZ / this.cellSize);
            const maxCz = Math.floor(maxZ / this.cellSize);
            const seen = new Set();
            const result = [];

            for (let cx = minCx; cx <= maxCx; cx++) {
                for (let cz = minCz; cz <= maxCz; cz++) {
                    const bucket = this.cells.get(cx + ',' + cz);
                    if (!bucket) continue;
                    for (let i = 0; i < bucket.length; i++) {
                        const item = bucket[i];
                        if (seen.has(item)) continue;
                        seen.add(item);
                        const b = item.aabb;
                        if (b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) {
                            result.push(item);
                        }
                    }
                }
            }
            return result;
        }

        raycast(origin, direction, maxDistance) {
            const maxDist = maxDistance > 0 ? maxDistance : 1000.0;
            const ox = origin.x, oy = origin.y, oz = origin.z;
            const dx = direction.x, dy = direction.y, dz = direction.z;
            const endX = ox + dx * maxDist;
            const endZ = oz + dz * maxDist;

            const candidates = this.queryAABB(
                Math.min(ox, endX) - 2,
                Math.min(oz, endZ) - 2,
                Math.max(ox, endX) + 2,
                Math.max(oz, endZ) + 2
            );

            let closestHit = null;
            let bestT = maxDist;

            for (let i = 0; i < candidates.length; i++) {
                const item = candidates[i];
                if (!item.blocksBullets && !item.blocksMovement) continue;
                const b = item.aabb;

                let tmin = 0.0;
                let tmax = bestT;

                if (Math.abs(dx) < 1e-8) {
                    if (ox < b.minX || ox > b.maxX) continue;
                } else {
                    const invD = 1.0 / dx;
                    let t1 = (b.minX - ox) * invD;
                    let t2 = (b.maxX - ox) * invD;
                    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
                    tmin = Math.max(tmin, t1);
                    tmax = Math.min(tmax, t2);
                    if (tmin > tmax) continue;
                }

                if (Math.abs(dy) < 1e-8) {
                    if (oy < b.minY || oy > b.maxY) continue;
                } else {
                    const invD = 1.0 / dy;
                    let t1 = (b.minY - oy) * invD;
                    let t2 = (b.maxY - oy) * invD;
                    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
                    tmin = Math.max(tmin, t1);
                    tmax = Math.min(tmax, t2);
                    if (tmin > tmax) continue;
                }

                if (Math.abs(dz) < 1e-8) {
                    if (oz < b.minZ || oz > b.maxZ) continue;
                } else {
                    const invD = 1.0 / dz;
                    let t1 = (b.minZ - oz) * invD;
                    let t2 = (b.maxZ - oz) * invD;
                    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
                    tmin = Math.max(tmin, t1);
                    tmax = Math.min(tmax, t2);
                    if (tmin > tmax) continue;
                }

                if (tmin >= 0 && tmin < bestT) {
                    bestT = tmin;
                    closestHit = {
                        distance: tmin,
                        point: { x: ox + dx * tmin, y: oy + dy * tmin, z: oz + dz * tmin },
                        collider: item
                    };
                }
            }

            return closestHit;
        }
    }

    class InstanceBatchCollector {
        constructor(THREE, disposables) {
            this.THREE = THREE;
            this.disposables = disposables;
            this.buckets = new Map();
            this._dummy = new THREE.Object3D();
        }

        addBox(matKey, material, x, centerY, z, w, h, d, rotY, rotX, colorHex) {
            const key = matKey + '|box';
            let bucket = this.buckets.get(key);
            if (!bucket) {
                const geo = new this.THREE.BoxGeometry(1, 1, 1);
                this.disposables.push(geo);
                bucket = {
                    geometry: geo,
                    material: material,
                    matrices: [],
                    colors: [],
                    hasColor: false
                };
                this.buckets.set(key, bucket);
            }

            this._dummy.position.set(x, centerY, z);
            this._dummy.rotation.set(rotX || 0, rotY || 0, 0);
            this._dummy.scale.set(w, h, d);
            this._dummy.updateMatrix();
            bucket.matrices.push(this._dummy.matrix.clone());

            if (typeof colorHex === 'number') {
                bucket.hasColor = true;
                bucket.colors.push(new this.THREE.Color(colorHex));
            } else {
                bucket.colors.push(null);
            }
        }

        addCylinder(matKey, material, x, centerY, z, radiusTop, radiusBottom, h, radialSegments, rotX, rotZ, rotY, colorHex) {
            const segs = radialSegments || 12;
            const ratioKey = Math.round((radiusTop / Math.max(1e-4, radiusBottom)) * 100);
            const key = matKey + '|cyl_' + segs + '_' + ratioKey;
            let bucket = this.buckets.get(key);
            if (!bucket) {
                const rTop = radiusBottom > 1e-4 ? (radiusTop / radiusBottom) : 0;
                const geo = new this.THREE.CylinderGeometry(rTop, 1.0, 1.0, segs);
                this.disposables.push(geo);
                bucket = {
                    geometry: geo,
                    material: material,
                    matrices: [],
                    colors: [],
                    hasColor: false
                };
                this.buckets.set(key, bucket);
            }

            this._dummy.position.set(x, centerY, z);
            this._dummy.rotation.set(rotX || 0, rotY || 0, rotZ || 0);
            const rScale = Math.max(radiusTop, radiusBottom);
            this._dummy.scale.set(rScale, h, rScale);
            this._dummy.updateMatrix();
            bucket.matrices.push(this._dummy.matrix.clone());

            if (typeof colorHex === 'number') {
                bucket.hasColor = true;
                bucket.colors.push(new this.THREE.Color(colorHex));
            } else {
                bucket.colors.push(null);
            }
        }

        flushToGroup(rootGroup) {
            const THREE = this.THREE;
            const defaultWhite = new THREE.Color(0xffffff);

            this.buckets.forEach((bucket, key) => {
                const count = bucket.matrices.length;
                if (count === 0) return;

                const instMesh = new THREE.InstancedMesh(bucket.geometry, bucket.material, count);
                instMesh.name = 'Batch_' + key;
                instMesh.castShadow = true;
                instMesh.receiveShadow = true;
                instMesh.frustumCulled = false;

                for (let i = 0; i < count; i++) {
                    instMesh.setMatrixAt(i, bucket.matrices[i]);
                    if (bucket.hasColor) {
                        instMesh.setColorAt(i, bucket.colors[i] || defaultWhite);
                    }
                }
                instMesh.instanceMatrix.needsUpdate = true;
                if (bucket.hasColor && instMesh.instanceColor) {
                    instMesh.instanceColor.needsUpdate = true;
                }
                rootGroup.add(instMesh);
            });

            this.buckets.clear();
        }
    }

    // 7B. 五大戰術訓練場與原創小型戰術地圖規格表（與 09_map_terrain_ground.js 100% 對齊）
    // ========================================================================

    const TACTICAL_MAP_SPECS = Object.freeze({
        warzone_urban_ruins: Object.freeze({
            id: 'warzone_urban_ruins',
            codeName: 'WARZONE_URBAN_RUINS',
            title: '戰火廢墟城鎮：斷垣殘壁街區',
            width: 110.0,
            depth: 110.0,
            gridX: 11,
            gridZ: 11,
            cellSize: 10.0,
            ceilingY: 16.0,
            playerSpawn: Object.freeze({ x: 55.0, y: 0.0, z: 10.0, yaw: Math.PI }),
            aliases: Object.freeze([
                'warzone_urban_ruins', 'urban_ruins', 'warzone_ruins',
                'warzone_ruined_street', 'modern_warfare_ruins'
            ])
        }),
        firing_range: Object.freeze({
        firing_range: Object.freeze({
            id: 'firing_range',
            codeName: 'BLACK_OPS_TACTICAL_RANGE',
            title: '黑色行動戰術評估靶場',
            width: 60.0,
            depth: 80.0,
            gridX: 6,
            gridZ: 8,
            cellSize: 10.0,
            ceilingY: 7.2,
            wallThickness: 0.4,
            playerSpawn: Object.freeze({ x: 10.0, y: 0.0, z: 6.0, yaw: Math.PI }),
            aliases: Object.freeze([
                'firing_range', 'black_ops_tactical_range', 'black_ops_range',
                'tactical_range', 'tactical_evaluation_range'
            ])
        }),
        zero_degree_server_vault: Object.freeze({
            id: 'zero_degree_server_vault',
            codeName: 'ZERO_DEGREE_SERVER_VAULT',
            title: '極地數據中心：零度伺服器機房',
            width: 100.0,
            depth: 100.0,
            gridX: 10,
            gridZ: 10,
            cellSize: 10.0,
            ceilingY: 7.2,
            mezzanineY: 3.6,
            playerSpawn: Object.freeze({ x: 50.0, y: 0.0, z: 6.0, yaw: Math.PI }),
            aliases: Object.freeze([
                'zero_degree_server_vault', 'tactical_depot', 'server_vault',
                'arctic_data_center', 'polar_datacenter'
            ])
        }),
        pier_24_rain_terminal: Object.freeze({
            id: 'pier_24_rain_terminal',
            codeName: 'PIER_24_RAIN_TERMINAL',
            title: '暴雨貨運站：24號高架月台',
            width: 120.0,
            depth: 90.0,
            gridX: 12,
            gridZ: 9,
            cellSize: 10.0,
            platformY: 1.2,
            playerSpawn: Object.freeze({ x: 6.0, y: 0.0, z: 45.0, yaw: -Math.PI * 0.5 }),
            aliases: Object.freeze([
                'pier_24_rain_terminal', 'pier_24', 'rain_terminal', 'cargo_terminal'
            ])
        }),
        midnight_broadcast_studio: Object.freeze({
            id: 'midnight_broadcast_studio',
            codeName: 'MIDNIGHT_BROADCAST_STUDIO',
            title: '廢棄電視台演播廳：午夜頻道',
            width: 110.0,
            depth: 110.0,
            gridX: 11,
            gridZ: 11,
            cellSize: 10.0,
            ceilingY: 7.2,
            controlRoomY: 3.6,
            playerSpawn: Object.freeze({ x: 55.0, y: 0.0, z: 12.0, yaw: Math.PI }),
            aliases: Object.freeze([
                'midnight_broadcast_studio', 'broadcast_studio', 'midnight_channel', 'tv_studio'
            ])
        }),
        outpost_lone_wolf: Object.freeze({
            id: 'outpost_lone_wolf',
            codeName: 'OUTPOST_LONE_WOLF',
            title: '沙漠前線雷達哨站：孤狼陣地',
            width: 130.0,
            depth: 130.0,
            gridX: 13,
            gridZ: 13,
            cellSize: 10.0,
            playerSpawn: Object.freeze({ x: 65.0, y: 0.0, z: 8.0, yaw: Math.PI }),
            aliases: Object.freeze([
                'outpost_lone_wolf', 'outpost_ridge', 'lone_wolf',
                'radar_outpost', 'desert_radar_outpost'
            ])
        })
    });

    function resolveTacticalMapSpec(mapId) {
        if (!mapId || typeof mapId !== 'string') return null;
        const normalized = mapId.trim().toLowerCase();
        const keys = Object.keys(TACTICAL_MAP_SPECS);
        for (let i = 0; i < keys.length; i++) {
            const spec = TACTICAL_MAP_SPECS[keys[i]];
            if (spec.id === normalized || spec.aliases.indexOf(normalized) !== -1) {
                return spec;
            }
        }
        return null;
    }

    // ========================================================================
    // 8. MapBuildings 主類別
    // ========================================================================

    class MapBuildings {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.terrain = null;
            this.textureFactory = null;
            this.currentMapId = 'warzone_urban_ruins';

            this.rootGroup = null;
            this.buildings = [];
            this.registeredColliderIds = [];
            this.spatialGrid = new SpatialColliderGrid(SPATIAL_CELL_SIZE);

            this.spawnPoints = [];
            this._blockRegistry = [];
            this._disposables = [];
            this._unsubscribers = [];
        }

        _resolveMapId(optsMapId) {
            if (optsMapId && typeof optsMapId === 'string') {
                const spec = resolveTacticalMapSpec(optsMapId);
                if (spec) return spec.id;
                if (optsMapId === 'warzone_ruined_street_legacy') return 'warzone_ruined_street_legacy';
                return 'warzone_urban_ruins';
            }
            if (GameState && typeof GameState.get === 'function') {
                const isRange = Boolean(GameState.get('match.isFiringRange', false));
                const stateMap = GameState.get('world.mapId', null);
                if (stateMap && typeof stateMap === 'string') {
                    const spec = resolveTacticalMapSpec(stateMap);
                    if (spec) return spec.id;
                    if (stateMap === 'warzone_ruined_street_legacy') return 'warzone_ruined_street_legacy';
                }
                if (isRange) return 'firing_range';
            }
            return 'warzone_urban_ruins';
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('10_map_buildings.js 需要 THREE 全域物件');
            }
            const opts = options || {};
            this.scene = opts.scene
                || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene())
                || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.terrain = opts.terrain || TacticalWarfare.MapTerrainGround || null;
            this.textureFactory = opts.pbrFactory || opts.textureFactory || TacticalWarfare.PBRTextureFactory || null;
            this.currentMapId = this._resolveMapId(opts.mapId);

            if (!this.scene) {
                throw new Error('10_map_buildings.js 找不到有效的 Three.js Scene');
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
                this.textureFactory = opts.pbrFactory || opts.textureFactory;
            }

            this.currentMapId = nextId;
            this.clear();

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'MapBuildings_' + this.currentMapId;
            this.scene.add(this.rootGroup);

            if (this.currentMapId === 'warzone_urban_ruins') {
                this._buildWarzoneUrbanRuins();
            } else if (this.currentMapId === 'zero_degree_server_vault') {
                this._buildZeroDegreeServerVault();
            } else if (this.currentMapId === 'pier_24_rain_terminal') {
                this._buildPier24RainTerminal();
            } else if (this.currentMapId === 'midnight_broadcast_studio') {
                this._buildMidnightBroadcastStudio();
            } else if (this.currentMapId === 'outpost_lone_wolf') {
                this._buildOutpostLoneWolf();
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this._buildWarzoneRuinedStreet();
            } else {
                this.currentMapId = 'firing_range';
                this._buildBlackOpsTacticalRange();
            }

            this._registerColliders();
            return this;
        }

        _bindEvents() {
            if (!EventBus) return;
            if (Events.GAME_RESET) {
                this._unsubscribers.push(EventBus.on(Events.GAME_RESET, () => {
                    this.setMap(this._resolveMapId(null));
                }));
            }
            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(EventBus.on(Events.STATE_CHANGED, (payload) => {
                    if (!payload) return;
                    if (payload.path === 'world.mapId' || payload.path === 'match.isFiringRange') {
                        const nextId = this._resolveMapId(null);
                        if (nextId !== this.currentMapId) {
                            this.setMap(nextId);
                        }
                    }
                }));
            }
        }

        _getGroundHeight(x, z) {
            if (this.currentMapId === 'pier_24_rain_terminal') {
                if (x >= 10.0 && x <= 110.0 && z >= 0.0 && z <= 30.0) {
                    return 1.2;
                }
                return 0.0;
            }
            if (this.terrain && typeof this.terrain.getHeightAt === 'function') {
                const h = this.terrain.getHeightAt(x, z);
                if (typeof h === 'number' && !Number.isNaN(h)) return h;
            }
            return 0.0;
        }

        getHeightAt(x, z) {
            return this._getGroundHeight(x, z);
        }

        getWalkableSurfaceHeightAt(x, z, currentY) {
            let bestY = this._getGroundHeight(x, z);

            const near = this.spatialGrid.queryAABB(x - 0.5, z - 0.5, x + 0.5, z + 0.5);
            const refY = typeof currentY === 'number' ? currentY : bestY;
            for (let i = 0; i < near.length; i++) {
                const item = near[i];
                if (!item.blocksMovement) continue;
                const b = item.aabb;
                if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
                let topY = b.maxY;
                if (item.ramp) {
                    const r = item.ramp;
                    const denom = (r.end - r.start);
                    const t = Math.abs(denom) > 1e-5
                        ? clamp(r.axis === 'x' ? (x - r.start) / denom : (z - r.start) / denom, 0, 1)
                        : 0;
                    topY = lerp(r.startY, r.endY, t);
                }
                if (topY <= refY + 0.42 && topY > bestY) {
                    bestY = topY;
                }
            }
            return bestY;
        }

        getWalkableHeightAt(x, currentY, z) {
            return this.getWalkableSurfaceHeightAt(x, z, currentY);
        }

        getFloorHeightAt(x, currentY, z) {
            return this.getWalkableSurfaceHeightAt(x, z, currentY);
        }

        getBlockInfoAt(x, z) {
            if (this._activeGridMeta) {
                const m = this._activeGridMeta;
                const gx = clamp(Math.floor(x / m.cellSize), 0, m.gridX - 1);
                const gz = clamp(Math.floor(z / m.cellSize), 0, m.gridZ - 1);
                return this._blockRegistry[gz * m.gridX + gx] || null;
            }
            return this._blockRegistry[0] || null;
        }

        getDistrictAt(x, z) {
            if (this.terrain && typeof this.terrain.getDistrictAt === 'function' && resolveTacticalMapSpec(this.currentMapId)) {
                return this.terrain.getDistrictAt(x, z);
            }
            const info = this.getBlockInfoAt(x, z);
            return (info && info.district) ? info.district : this.currentMapId;
        }

        getPlayerSpawnPoint() {
            const spec = resolveTacticalMapSpec(this.currentMapId);
            if (spec) {
                return { x: spec.playerSpawn.x, y: spec.playerSpawn.y, z: spec.playerSpawn.z, yaw: spec.playerSpawn.yaw };
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return { x: 0.0, y: 0.0, z: 16.0 };
            }
            const fallback = TACTICAL_MAP_SPECS.firing_range.playerSpawn;
            return { x: fallback.x, y: fallback.y, z: fallback.z, yaw: fallback.yaw };
        }
        getSpawnPoints() {
            return this.spawnPoints.slice();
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

        queryCollidersNear(x, z, radius) {
            const r = typeof radius === 'number' && radius > 0 ? radius : 14.0;
            return this.spatialGrid.queryAABB(x - r, z - r, x + r, z + r);
        }

        getColliders() {
            return this.buildings;
        }

        getObstacles() {
            return this.buildings;
        }

        getBuildings() {
            return this.buildings;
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

        _registerElement(cfg) {
            const baseY = cfg.baseY !== undefined ? cfg.baseY : (this._getGroundHeight(cfg.x, cfg.z) + (cfg.yOffset || 0));
            const aabb = computeRotatedAABB(cfg.x, baseY, cfg.z, cfg.width, cfg.height, cfg.depth, cfg.rotY, cfg.rotX);

            const entry = {
                id: cfg.id,
                kind: cfg.kind || 'structure',
                x: cfg.x,
                y: baseY,
                z: cfg.z,
                width: cfg.width,
                height: cfg.height,
                depth: cfg.depth,
                aabb: aabb,
                surfaceType: cfg.surfaceType || 'concrete',
                blocksMovement: cfg.blocksMovement !== false,
                blocksBullets: cfg.blocksBullets !== false,
                ramp: cfg.ramp || null
            };

            this.buildings.push(entry);
            this.spatialGrid.insert(entry);

            if (!cfg.skipVisual && this._activeBatch && cfg.material) {
                this._activeBatch.addBox(
                    cfg.matKey || 'concrete',
                    cfg.material,
                    cfg.x,
                    baseY + cfg.height * 0.5,
                    cfg.z,
                    cfg.width,
                    cfg.height,
                    cfg.depth,
                    cfg.rotY || 0,
                    cfg.rotX || 0,
                    cfg.colorHex
                );
            }
            return entry;
        }

        _addStructuralBox(cfg) {
            const THREE = global.THREE;
            const groundY = cfg.useAbsoluteY ? 0 : this._getGroundHeight(cfg.x, cfg.z);
            const baseY = cfg.baseY !== undefined ? cfg.baseY : (groundY + (cfg.yOffset || 0));
            const geo = new THREE.BoxGeometry(cfg.width, cfg.height, cfg.depth);
            this._disposables.push(geo);

            const mesh = new THREE.Mesh(geo, cfg.material);
            mesh.name = cfg.id;
            mesh.position.set(cfg.x, baseY + cfg.height * 0.5, cfg.z);
            if (cfg.rotY) mesh.rotation.y = cfg.rotY;
            if (cfg.rotX) mesh.rotation.x = cfg.rotX;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            this.rootGroup.add(mesh);

            const aabb = computeRotatedAABB(cfg.x, baseY, cfg.z, cfg.width, cfg.height, cfg.depth, cfg.rotY, cfg.rotX);
            const entry = {
                id: cfg.id,
                kind: cfg.kind || 'box',
                x: cfg.x, y: baseY, z: cfg.z,
                width: cfg.width, height: cfg.height, depth: cfg.depth,
                aabb: aabb,
                surfaceType: cfg.surfaceType || 'concrete',
                blocksMovement: cfg.blocksMovement !== false,
                blocksBullets: cfg.blocksBullets !== false,
                ramp: cfg.ramp || null
            };
            this.buildings.push(entry);
            this.spatialGrid.insert(entry);
            return entry;
        }

        // ====================================================================
        // 9. 保留既有地圖：室內靶場（firing_range）與經典殘破街道（legacy）
        // ====================================================================

        _buildIndoorRangeStructure() {
            const THREE = global.THREE;
            const concTex = createConcretePBRTextures(THREE, this._disposables, 6, 3);
            const foamTex = createAcousticFoamTexture(THREE, this._disposables);
            const indTex = createIndustrialWallTexture(THREE, this._disposables);

            const wallMat = new THREE.MeshStandardMaterial({
                color: 0x6c737c,
                map: indTex,
                bumpMap: concTex.bumpMap,
                bumpScale: 0.03,
                roughness: 0.82,
                metalness: 0.12
            });
            const acousticMat = new THREE.MeshStandardMaterial({
                color: 0x2b313a,
                map: foamTex,
                roughness: 0.92,
                metalness: 0.04
            });
            const steelMat = new THREE.MeshStandardMaterial({
                color: 0x242a32,
                roughness: 0.42,
                metalness: 0.76
            });
            const benchMat = new THREE.MeshStandardMaterial({
                color: 0x3e4650,
                roughness: 0.62,
                metalness: 0.38
            });
            const backstopMat = new THREE.MeshStandardMaterial({
                color: 0x1c2026,
                roughness: 0.75,
                metalness: 0.45
            });
            this._disposables.push(wallMat, acousticMat, steelMat, benchMat, backstopMat);

            const hw = RANGE_DIMENSIONS.halfWidth;
            const wh = RANGE_DIMENSIONS.wallHeight;
            const fz = RANGE_DIMENSIONS.frontZ;
            const bz = RANGE_DIMENSIONS.backZ;
            const lenZ = fz - bz;
            const midZ = (fz + bz) * 0.5;

            // 左右側混凝土外牆與吸音泡棉內襯
            this._addStructuralBox({
                id: 'range_wall_west', kind: 'range_wall',
                x: -hw - 0.5, baseY: 0, z: midZ,
                width: 1.0, height: wh, depth: lenZ + 2.0,
                material: wallMat, surfaceType: 'concrete', useAbsoluteY: true
            });
            this._addStructuralBox({
                id: 'range_wall_east', kind: 'range_wall',
                x: hw + 0.5, baseY: 0, z: midZ,
                width: 1.0, height: wh, depth: lenZ + 2.0,
                material: wallMat, surfaceType: 'concrete', useAbsoluteY: true
            });
            this._addStructuralBox({
                id: 'range_foam_west', kind: 'range_acoustic',
                x: -hw + 0.08, baseY: 1.0, z: midZ,
                width: 0.16, height: wh - 1.4, depth: lenZ - 1.0,
                material: acousticMat, surfaceType: 'wood', blocksMovement: false, blocksBullets: false, useAbsoluteY: true
            });
            this._addStructuralBox({
                id: 'range_foam_east', kind: 'range_acoustic',
                x: hw - 0.08, baseY: 1.0, z: midZ,
                width: 0.16, height: wh - 1.4, depth: lenZ - 1.0,
                material: acousticMat, surfaceType: 'wood', blocksMovement: false, blocksBullets: false, useAbsoluteY: true
            });

            // 前後端牆與防彈鋼板斜坡擋彈牆（Backstop）
            this._addStructuralBox({
                id: 'range_wall_south', kind: 'range_wall',
                x: 0, baseY: 0, z: fz + 0.5,
                width: hw * 2 + 2.0, height: wh, depth: 1.0,
                material: wallMat, surfaceType: 'concrete', useAbsoluteY: true
            });
            this._addStructuralBox({
                id: 'range_wall_north', kind: 'range_wall',
                x: 0, baseY: 0, z: bz - 0.5,
                width: hw * 2 + 2.0, height: wh, depth: 1.0,
                material: wallMat, surfaceType: 'concrete', useAbsoluteY: true
            });
            this._addStructuralBox({
                id: 'range_bullet_backstop', kind: 'range_backstop',
                x: 0, baseY: 0, z: bz + 1.2,
                width: hw * 2 - 0.4, height: wh - 0.4, depth: 1.4,
                rotX: 0.24,
                material: backstopMat, surfaceType: 'steel', useAbsoluteY: true
            });

            // 屋頂與防跳彈鋼結構頂棚擋板（Baffles）
            this._addStructuralBox({
                id: 'range_ceiling_slab', kind: 'range_ceiling',
                x: 0, baseY: wh, z: midZ,
                width: hw * 2 + 2.0, height: 0.5, depth: lenZ + 2.0,
                material: wallMat, surfaceType: 'concrete', blocksMovement: false, useAbsoluteY: true
            });

            for (let z = 2.0; z >= bz + 6.0; z -= 6.0) {
                this._addStructuralBox({
                    id: 'range_baffle_' + Math.abs(Math.round(z)), kind: 'range_baffle',
                    x: 0, baseY: wh - 1.15, z: z,
                    width: hw * 2 - 0.4, height: 1.15, depth: 0.28,
                    material: steelMat, surfaceType: 'steel', blocksMovement: false, useAbsoluteY: true
                });
            }

            // 4 條標準射擊道隔板與射擊台（Z = 5.2）
            const stallDividersX = [-8.8, -4.4, 0.0, 4.4, 8.8];
            for (let i = 0; i < stallDividersX.length; i++) {
                this._addStructuralBox({
                    id: 'range_stall_div_' + i, kind: 'range_stall',
                    x: stallDividersX[i], baseY: 0, z: 5.2,
                    width: 0.16, height: 2.35, depth: 2.2,
                    material: steelMat, surfaceType: 'steel', useAbsoluteY: true
                });
            }

            for (let i = 0; i < SHOOTING_LANES_X.length; i++) {
                this._addStructuralBox({
                    id: 'range_bench_' + i, kind: 'range_bench',
                    x: SHOOTING_LANES_X[i], baseY: 0, z: 4.55,
                    width: 4.1, height: 0.96, depth: 0.85,
                    material: benchMat, surfaceType: 'steel', useAbsoluteY: true
                });
            }

            this.spawnPoints = [];
        }

        _buildWarzoneRuinedStreet() {
            const THREE = global.THREE;
            const concTex = createConcretePBRTextures(THREE, this._disposables, 2, 2);

            for (let i = 0; i < WARZONE_STREET_BUILDINGS.length; i++) {
                const b = WARZONE_STREET_BUILDINGS[i];
                const mat = new THREE.MeshStandardMaterial({
                    color: b.color,
                    map: concTex.map,
                    bumpMap: concTex.bumpMap,
                    bumpScale: 0.04,
                    roughness: 0.88,
                    metalness: 0.08
                });
                this._disposables.push(mat);

                this._addStructuralBox({
                    id: b.id,
                    kind: b.kind,
                    x: b.x,
                    z: b.z,
                    width: b.width,
                    height: b.height,
                    depth: b.depth,
                    rotY: b.rotationY || 0,
                    material: mat,
                    surfaceType: b.surfaceType || 'concrete'
                });
            }

            this.spawnPoints = [
                { x: -7.5, y: 0.0, z: -24.0, sector: 'legacy_street_nw' },
                { x: 7.5, y: 0.0, z: -24.0, sector: 'legacy_street_ne' },
                { x: -8.0, y: 0.0, z: -6.0, sector: 'legacy_street_w' },
                { x: 8.0, y: 0.0, z: -6.0, sector: 'legacy_street_e' },
                { x: 0.0, y: 0.0, z: -28.0, sector: 'legacy_street_n' }
            ];
        }

        // ====================================================================
        // 10B. 五大戰術地圖共用材質與幾何輔助工具
        // ====================================================================

        _createTacticalRangeMaterials() {
            const THREE = global.THREE;
            const concTex = createConcretePBRTextures(THREE, this._disposables, 2, 2);
            const foamTex = createAcousticFoamTexture(THREE, this._disposables);
            const indTex = createIndustrialWallTexture(THREE, this._disposables);
            const corrTex = createCorrugatedMetalPBRTextures(THREE, this._disposables);
            const helipadTex = createHelipadTexture(THREE, this._disposables);

            const makeStd = (opts) => {
                const m = new THREE.MeshStandardMaterial(opts);
                this._disposables.push(m);
                return m;
            };

            return {
                darkWall: makeStd({ color: 0x3b4048, map: indTex, bumpMap: concTex.bumpMap, bumpScale: 0.03, roughness: 0.84, metalness: 0.14 }),
                concrete: makeStd({ color: 0x8f96a0, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.03, roughness: 0.85, metalness: 0.06 }),
                concreteDark: makeStd({ color: 0x4d535c, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.04, roughness: 0.88, metalness: 0.08 }),
                desertWall: makeStd({ color: 0xb9a484, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.04, roughness: 0.9, metalness: 0.03 }),
                epoxyFloor: makeStd({ color: 0x2c3138, roughness: 0.48, metalness: 0.22 }),
                wetAsphalt: makeStd({ color: 0x1e232a, roughness: 0.22, metalness: 0.35 }),
                carpetDark: makeStd({ color: 0x2b303a, roughness: 0.95, metalness: 0.01 }),
                marble: makeStd({ color: 0xd8dce2, roughness: 0.28, metalness: 0.12 }),
                acousticFoam: makeStd({ color: 0x232730, map: foamTex, roughness: 0.94, metalness: 0.03 }),
                matteSteel: makeStd({ color: 0x1d2229, roughness: 0.42, metalness: 0.78 }),
                silverSteel: makeStd({ color: 0x9aa4b0, roughness: 0.32, metalness: 0.84 }),
                grateSteel: makeStd({ color: 0x4a5562, roughness: 0.46, metalness: 0.75, transparent: true, opacity: 0.78 }),
                corrugated: makeStd({ color: 0xffffff, map: corrTex.map, bumpMap: corrTex.bumpMap, bumpScale: 0.05, roughness: 0.56, metalness: 0.45 }),
                plywood: makeStd({ color: 0x9e7b52, roughness: 0.82, metalness: 0.04 }),
                woodCrate: makeStd({ color: 0x7c5c38, roughness: 0.86, metalness: 0.04 }),
                rubberBlack: makeStd({ color: 0x16191d, roughness: 0.9, metalness: 0.06 }),
                ammoGreen: makeStd({ color: 0x3b4f39, roughness: 0.72, metalness: 0.28 }),
                gantryBlue: makeStd({ color: 0x19578c, roughness: 0.45, metalness: 0.65 }),
                sandbag: makeStd({ color: 0x8e7c5b, roughness: 0.94, metalness: 0.02 }),
                tentOlive: makeStd({ color: 0x3e513c, roughness: 0.88, metalness: 0.04 }),
                radarWhite: makeStd({ color: 0xe6ebf0, roughness: 0.42, metalness: 0.12 }),
                glassBulletproof: makeStd({ color: 0x588eb5, roughness: 0.1, metalness: 0.22, transparent: true, opacity: 0.44 }),
                liquidNitrogen: makeStd({ color: 0x3ad8ff, emissive: 0x1496d4, emissiveIntensity: 1.4, roughness: 0.15, transparent: true, opacity: 0.68 }),
                lightColdWhite: makeStd({ color: 0xeaf6ff, emissive: 0xcfeaff, emissiveIntensity: 1.8, roughness: 0.2 }),
                lightWarmAmber: makeStd({ color: 0xffb84d, emissive: 0xff981a, emissiveIntensity: 1.7, roughness: 0.25 }),
                beaconRed: makeStd({ color: 0xff2626, emissive: 0xff1414, emissiveIntensity: 2.0, roughness: 0.25 }),
                beaconGreen: makeStd({ color: 0x26ff6a, emissive: 0x12d84f, emissiveIntensity: 1.7, roughness: 0.25 }),
                targetEnemy: makeStd({ color: 0xb8322a, roughness: 0.78, metalness: 0.1 }),
                targetHostage: makeStd({ color: 0x2c6eb5, roughness: 0.78, metalness: 0.1 }),
                lineWhite: makeStd({ color: 0xe8edf2, roughness: 0.7, metalness: 0.05 }),
                helipadPad: makeStd({ color: 0xffffff, map: helipadTex, roughness: 0.78, metalness: 0.08 })
            };
        }

        _initGridRegistry(gridX, gridZ, cellSize, defaultDistrict) {
            const total = gridX * gridZ;
            this._activeGridMeta = { gridX: gridX, gridZ: gridZ, cellSize: cellSize };
            this._blockRegistry = new Array(total);
            for (let gz = 0; gz < gridZ; gz++) {
                for (let gx = 0; gx < gridX; gx++) {
                    const minX = gx * cellSize;
                    const minZ = gz * cellSize;
                    this._blockRegistry[gz * gridX + gx] = {
                        gx: gx,
                        gz: gz,
                        minX: minX,
                        maxX: minX + cellSize,
                        minZ: minZ,
                        maxZ: minZ + cellSize,
                        centerX: minX + cellSize * 0.5,
                        centerZ: minZ + cellSize * 0.5,
                        district: defaultDistrict
                    };
                }
            }
        }

        _buildBoxStaircase(idPrefix, x, baseY, z, width, totalHeight, runLength, stepCount, climbDir, matKey, mat, surfaceType) {
            const rise = totalHeight / stepCount;
            const run = runLength / stepCount;
            const alongX = (climbDir === '+x' || climbDir === '-x');
            const sign = (climbDir === '+x' || climbDir === '+z') ? 1 : -1;

            for (let i = 0; i < stepCount; i++) {
                const stepTop = baseY + (i + 1) * rise;
                const offset = -sign * (runLength * 0.5) + sign * ((i + 0.5) * run);
                this._activeBatch.addBox(
                    matKey, mat,
                    alongX ? (x + offset) : x,
                    baseY + (stepTop - baseY) * 0.5,
                    alongX ? z : (z + offset),
                    alongX ? run : width,
                    stepTop - baseY,
                    alongX ? width : run
                );
            }

            const startCoord = alongX ? (x - sign * runLength * 0.5) : (z - sign * runLength * 0.5);
            const endCoord = alongX ? (x + sign * runLength * 0.5) : (z + sign * runLength * 0.5);
            this._registerElement({
                id: idPrefix + '_ramp_collider',
                kind: 'stair_ramp',
                x: x,
                baseY: baseY,
                z: z,
                width: alongX ? runLength : width,
                height: totalHeight,
                depth: alongX ? width : runLength,
                surfaceType: surfaceType || 'steel',
                blocksMovement: true,
                blocksBullets: true,
                skipVisual: true,
                ramp: {
                    axis: alongX ? 'x' : 'z',
                    start: startCoord,
                    end: endCoord,
                    startY: baseY,
                    endY: baseY + totalHeight
                }
            });
        }

        // ====================================================================
        // ====================================================================
        // 10B-2. 主戰場：【戰火廢墟城鎮：斷垣殘壁街區】（110 × 110，CoD 現代戰爭寫實廢墟風）
        // ====================================================================

        _buildWarzoneUrbanRuins() {
            const THREE = global.THREE;
            const concTex = createConcretePBRTextures(THREE, this._disposables, 2, 2);
            const corrTex = createCorrugatedMetalPBRTextures(THREE, this._disposables);
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(11, 11, 10.0, 'warzone_urban_ruins');

            const makeStd = (opts) => {
                const m = new THREE.MeshStandardMaterial(opts);
                this._disposables.push(m);
                return m;
            };

            // 去飽和、高粗糙度 PBR 廢墟材質調色盤（徹底消除塑膠與賽博龐克反光）
            const M = {
                weatheredConcrete: makeStd({ color: 0x5d5a53, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.05, roughness: 0.93, metalness: 0.04 }),
                darkConcrete:      makeStd({ color: 0x413f3a, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.06, roughness: 0.95, metalness: 0.05 }),
                scorchedBrick:     makeStd({ color: 0x52372f, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.05, roughness: 0.94, metalness: 0.03 }),
                sandstonePlaster:  makeStd({ color: 0x786d5c, map: concTex.map, bumpMap: concTex.bumpMap, bumpScale: 0.04, roughness: 0.92, metalness: 0.02 }),
                rustedRebar:       makeStd({ color: 0x3d2219, roughness: 0.84, metalness: 0.38 }),
                rustedCorrugated:  makeStd({ color: 0x6b584c, map: corrTex.map, bumpMap: corrTex.bumpMap, bumpScale: 0.06, roughness: 0.88, metalness: 0.25 }),
                charredTimber:     makeStd({ color: 0x2b241e, roughness: 0.96, metalness: 0.02 }),
                sandbag:           makeStd({ color: 0x7b6f5d, roughness: 0.95, metalness: 0.01 }),
                wreckedArmor:      makeStd({ color: 0x3b4036, roughness: 0.86, metalness: 0.28 }),
                burnedChassis:     makeStd({ color: 0x22201e, roughness: 0.92, metalness: 0.22 })
            };

            // 輔助 1：砲擊斷裂鋸齒狀殘牆 + 外露生鏽鋼筋（Exposed Rebar）
            const addJaggedRuinedWall = (idPrefix, cx, baseY, cz, length, maxH, depth, alongX, matKey, mat, seed) => {
                const segCount = Math.max(3, Math.min(7, Math.round(length / 2.2)));
                const segLen = length / segCount;
                for (let s = 0; s < segCount; s++) {
                    const r = hash2D(s + seed, seed * 3 + 7, 101);
                    // 中間段模擬砲擊缺口較矮，兩端較高
                    const edgeFactor = Math.abs((s / (segCount - 1)) * 2.0 - 1.0);
                    const hFactor = clamp(0.32 + edgeFactor * 0.45 + r * 0.35, 0.28, 1.05);
                    const segH = Math.max(0.85, maxH * hFactor);
                    const offset = -length * 0.5 + (s + 0.5) * segLen;
                    const sx = alongX ? (cx + offset) : cx;
                    const sz = alongX ? cz : (cz + offset);

                    this._registerElement({
                        id: idPrefix + '_seg_' + s,
                        kind: 'ruined_wall',
                        x: sx, baseY: baseY, z: sz,
                        width: alongX ? segLen : depth,
                        height: segH,
                        depth: alongX ? depth : segLen,
                        matKey: matKey, material: mat, surfaceType: 'concrete'
                    });

                    // 在斷牆頂部插入 2~3 根外露扭曲生鏽鋼筋
                    const rebarCount = 2 + (s % 2);
                    for (let rb = 0; rb < rebarCount; rb++) {
                        const rbShift = ((rb + 0.5) / rebarCount - 0.5) * (segLen * 0.72);
                        const rx = alongX ? (sx + rbShift) : (sx + ((rb % 2 === 0 ? 1 : -1) * 0.06));
                        const rz = alongX ? (sz + ((rb % 2 === 0 ? 1 : -1) * 0.06)) : (sz + rbShift);
                        const rbH = 0.28 + hash2D(s * 5 + rb, seed, 202) * 0.42;
                        const tiltX = (hash2D(rb, s, 303) - 0.5) * 0.45;
                        const tiltZ = (hash2D(s, rb, 404) - 0.5) * 0.45;
                        batch.addCylinder('rebar', M.rustedRebar, rx, baseY + segH + rbH * 0.45, rz, 0.022, 0.026, rbH, 6, tiltX, tiltZ, 0);
                    }
                }
            };

            // 輔助 2：不規則混凝土瓦礫與焦木碎塊堆（消除建築牆角直角生硬感）
            const addRubblePile = (cx, cz, radius, maxH, seed) => {
                const count = 9;
                for (let i = 0; i < count; i++) {
                    const a = hash2D(i, seed, 11) * Math.PI * 2;
                    const dist = hash2D(seed, i, 22) * radius;
                    const rx = cx + Math.cos(a) * dist;
                    const rz = cz + Math.sin(a) * dist;
                    const falloff = 1.0 - (dist / Math.max(0.1, radius)) * 0.65;
                    const w = 0.55 + hash2D(i * 3, seed, 33) * 0.95;
                    const h = Math.max(0.22, (0.28 + hash2D(i, seed * 2, 44) * maxH) * falloff);
                    const d = 0.55 + hash2D(seed, i * 5, 55) * 0.95;
                    const rotY = hash2D(i, seed, 66) * Math.PI;
                    const rotX = (hash2D(i + 1, seed, 77) - 0.5) * 0.42;
                    const isDark = (i % 3 === 0);
                    batch.addBox(
                        isDark ? 'dark_conc' : 'weathered_conc',
                        isDark ? M.darkConcrete : M.weatheredConcrete,
                        rx, h * 0.42, rz, w, h, d, rotY, rotX
                    );
                }
                // 穿插一根焦黑斷裂木樑
                const beamAngle = hash2D(seed, 9, 88) * Math.PI;
                batch.addBox('charred_timber', M.charredTimber, cx, 0.28, cz, 0.18, 0.18, radius * 1.45, beamAngle, 0.24);
            };

            // 輔助 3：軍事沙包掩體（雙層交錯堆疊）
            const addSandbagBunker = (idPrefix, cx, cz, width, depth, rotY) => {
                this._registerElement({
                    id: idPrefix,
                    kind: 'sandbag_cover',
                    x: cx, baseY: 0, z: cz,
                    width: width, height: 1.08, depth: depth,
                    rotY: rotY || 0,
                    matKey: 'sandbag', material: M.sandbag, surfaceType: 'sand'
                });
            };

            // 輔助 4：紐澤西水泥防撞護欄陣列（Jersey Barriers）
            const addJerseyBarriers = (idPrefix, startX, startZ, stepX, stepZ, count, rotY) => {
                for (let i = 0; i < count; i++) {
                    const bx = startX + stepX * i;
                    const bz = startZ + stepZ * i;
                    const jitterRot = (rotY || 0) + (hash2D(i, Math.round(bx), 91) - 0.5) * 0.16;
                    this._registerElement({
                        id: idPrefix + '_' + i,
                        kind: 'jersey_barrier',
                        x: bx, baseY: 0, z: bz,
                        width: 2.6, height: 1.12, depth: 0.68,
                        rotY: jitterRot,
                        matKey: 'weathered_conc', material: M.weatheredConcrete, surfaceType: 'concrete'
                    });
                }
            };

            // 輔助 5：燒毀報廢軍用裝甲車／皮卡殘骸
            const addWreckedVehicle = (idPrefix, cx, cz, rotY) => {
                this._registerElement({
                    id: idPrefix + '_hull',
                    kind: 'vehicle_wreck',
                    x: cx, baseY: 0.25, z: cz,
                    width: 2.5, height: 1.35, depth: 5.4,
                    rotY: rotY,
                    matKey: 'wrecked_armor', material: M.wreckedArmor, surfaceType: 'steel'
                });
                this._registerElement({
                    id: idPrefix + '_turret',
                    kind: 'vehicle_wreck_top',
                    x: cx, baseY: 1.55, z: cz,
                    width: 1.75, height: 0.65, depth: 2.4,
                    rotY: rotY + 0.28,
                    matKey: 'burned_chassis', material: M.burnedChassis, surfaceType: 'steel'
                });
                // 底盤焦黑輪胎與懸吊殘骸
                batch.addBox('burned_chassis', M.burnedChassis, cx, 0.22, cz, 2.65, 0.44, 5.1, rotY, 0);
            };

            // ----------------------------------------------------------------
            // 1. 外圍戰區封鎖斷牆（110 × 110 邊界）
            // ----------------------------------------------------------------
            addJaggedRuinedWall('ruins_perim_s1', 24.0, 0, 0.4, 46.0, 3.8, 0.6, true, 'dark_conc', M.darkConcrete, 11);
            addJaggedRuinedWall('ruins_perim_s2', 86.0, 0, 0.4, 46.0, 3.8, 0.6, true, 'dark_conc', M.darkConcrete, 12);
            addJaggedRuinedWall('ruins_perim_n1', 24.0, 0, 109.6, 46.0, 4.0, 0.6, true, 'dark_conc', M.darkConcrete, 13);
            addJaggedRuinedWall('ruins_perim_n2', 86.0, 0, 109.6, 46.0, 4.0, 0.6, true, 'dark_conc', M.darkConcrete, 14);
            addJaggedRuinedWall('ruins_perim_w', 0.4, 0, 55.0, 108.0, 4.2, 0.6, false, 'dark_conc', M.darkConcrete, 15);
            addJaggedRuinedWall('ruins_perim_e', 109.6, 0, 55.0, 108.0, 4.2, 0.6, false, 'dark_conc', M.darkConcrete, 16);

            // 南北前線檢查哨沙包與水泥護欄
            addSandbagBunker('ruins_south_cp_w', 47.5, 6.5, 4.5, 0.9, 0.08);
            addSandbagBunker('ruins_south_cp_e', 62.5, 6.5, 4.5, 0.9, -0.08);
            addSandbagBunker('ruins_north_cp_w', 47.5, 103.5, 4.5, 0.9, -0.06);
            addSandbagBunker('ruins_north_cp_e', 62.5, 103.5, 4.5, 0.9, 0.06);

            // ----------------------------------------------------------------
            // 2. 西南區：三層砲擊坍塌公寓大樓（X: 16~36, Z: 22~46）
            // ----------------------------------------------------------------
            // 一樓承重殘牆（留出臨街突破口與側門）
            addJaggedRuinedWall('ruins_sw_w', 16.25, 0, 34.0, 24.0, 3.6, 0.5, false, 'weathered_conc', M.weatheredConcrete, 21);
            addJaggedRuinedWall('ruins_sw_s', 26.0, 0, 22.25, 20.0, 3.6, 0.5, true, 'weathered_conc', M.weatheredConcrete, 22);
            addJaggedRuinedWall('ruins_sw_n1', 20.5, 0, 45.75, 9.0, 3.6, 0.5, true, 'weathered_conc', M.weatheredConcrete, 23);
            addJaggedRuinedWall('ruins_sw_e1', 35.75, 0, 27.5, 11.0, 3.6, 0.5, false, 'weathered_conc', M.weatheredConcrete, 24);
            addJaggedRuinedWall('ruins_sw_e2', 35.75, 0, 41.5, 9.0, 3.6, 0.5, false, 'weathered_conc', M.weatheredConcrete, 25);

            // 二樓混凝土樓板（Y = 3.6m）+ 坍塌傾斜樓板斜坡（可走上二樓狙擊點）
            this._registerElement({
                id: 'ruins_sw_floor2',
                kind: 'floor_slab',
                x: 24.0, baseY: 3.35, z: 32.0,
                width: 16.0, height: 0.25, depth: 18.0,
                matKey: 'weathered_conc', material: M.weatheredConcrete, surfaceType: 'concrete'
            });
            this._buildBoxStaircase('ruins_sw_collapsed_ramp', 30.5, 0.0, 41.5, 3.4, 3.6, 6.6, 12, '-z', 'dark_conc', M.darkConcrete, 'concrete');
            // 視覺上疊加傾斜斷裂水泥板與外露鋼筋
            batch.addBox('weathered_conc', M.weatheredConcrete, 30.5, 1.85, 41.5, 3.5, 0.22, 7.2, 0, -0.50);

            // 二樓與三樓局部斷裂女牆（狙擊掩體）
            addJaggedRuinedWall('ruins_sw_f2_e', 31.75, 3.6, 32.0, 18.0, 2.4, 0.45, false, 'sandstone', M.sandstonePlaster, 26);
            addJaggedRuinedWall('ruins_sw_f2_n', 24.0, 3.6, 40.75, 16.0, 2.8, 0.45, true, 'sandstone', M.sandstonePlaster, 27);
            // 三樓角落殘塔（Y = 7.2m）
            this._registerElement({
                id: 'ruins_sw_floor3',
                kind: 'roof_slab',
                x: 20.0, baseY: 7.0, z: 27.0,
                width: 8.0, height: 0.2, depth: 10.0,
                matKey: 'dark_conc', material: M.darkConcrete, surfaceType: 'concrete'
            });
            addJaggedRuinedWall('ruins_sw_f3_e', 23.8, 7.2, 27.0, 10.0, 2.2, 0.4, false, 'weathered_conc', M.weatheredConcrete, 28);
            addRubblePile(36.8, 35.0, 3.4, 1.35, 29);

            // ----------------------------------------------------------------
            // 3. 西北區：焦黑紅磚旅館廢墟（X: 16~36, Z: 64~88）
            // ----------------------------------------------------------------
            addJaggedRuinedWall('ruins_nw_w', 16.25, 0, 76.0, 24.0, 4.2, 0.5, false, 'scorched_brick', M.scorchedBrick, 31);
            addJaggedRuinedWall('ruins_nw_n', 26.0, 0, 87.75, 20.0, 4.4, 0.5, true, 'scorched_brick', M.scorchedBrick, 32);
            addJaggedRuinedWall('ruins_nw_s1', 21.0, 0, 64.25, 10.0, 3.6, 0.5, true, 'scorched_brick', M.scorchedBrick, 33);
            addJaggedRuinedWall('ruins_nw_e1', 35.75, 0, 81.5, 12.0, 3.6, 0.5, false, 'scorched_brick', M.scorchedBrick, 34);
            addJaggedRuinedWall('ruins_nw_e2', 35.75, 0, 68.5, 9.0, 3.6, 0.5, false, 'scorched_brick', M.scorchedBrick, 35);

            this._registerElement({
                id: 'ruins_nw_floor2',
                kind: 'floor_slab',
                x: 26.0, baseY: 3.35, z: 77.0,
                width: 19.0, height: 0.25, depth: 20.0,
                matKey: 'dark_conc', material: M.darkConcrete, surfaceType: 'concrete'
            });
            this._buildBoxStaircase('ruins_nw_stair', 20.0, 0.0, 70.0, 2.8, 3.6, 6.0, 12, '+z', 'charred_timber', M.charredTimber, 'wood');
            addJaggedRuinedWall('ruins_nw_f2_e', 35.25, 3.6, 77.0, 20.0, 1.6, 0.45, false, 'scorched_brick', M.scorchedBrick, 36);
            addJaggedRuinedWall('ruins_nw_f2_s', 26.0, 3.6, 67.25, 19.0, 2.2, 0.45, true, 'scorched_brick', M.scorchedBrick, 37);
            addRubblePile(36.5, 64.5, 3.8, 1.5, 38);

            // ----------------------------------------------------------------
            // 4. 東南區：轟炸市政銀行廢墟（X: 74~94, Z: 22~46）
            // ----------------------------------------------------------------
            addJaggedRuinedWall('ruins_se_e', 93.75, 0, 34.0, 24.0, 4.0, 0.55, false, 'sandstone', M.sandstonePlaster, 41);
            addJaggedRuinedWall('ruins_se_s', 84.0, 0, 22.25, 20.0, 3.8, 0.55, true, 'sandstone', M.sandstonePlaster, 42);
            addJaggedRuinedWall('ruins_se_n1', 89.0, 0, 45.75, 10.0, 3.6, 0.55, true, 'sandstone', M.sandstonePlaster, 43);
            addJaggedRuinedWall('ruins_se_w1', 74.25, 0, 28.0, 12.0, 3.6, 0.55, false, 'sandstone', M.sandstonePlaster, 44);
            addJaggedRuinedWall('ruins_se_w2', 74.25, 0, 41.0, 9.0, 3.6, 0.55, false, 'sandstone', M.sandstonePlaster, 45);

            // 銀行大廳厚重混凝土斷柱
            const bankPillars = [[79, 28], [79, 39], [87, 28], [87, 39]];
            for (let p = 0; p < bankPillars.length; p++) {
                this._registerElement({
                    id: 'ruins_se_pillar_' + p,
                    kind: 'concrete_pillar',
                    x: bankPillars[p][0], baseY: 0, z: bankPillars[p][1],
                    width: 0.9, height: 3.6, depth: 0.9,
                    matKey: 'weathered_conc', material: M.weatheredConcrete, surfaceType: 'concrete'
                });
            }

            this._registerElement({
                id: 'ruins_se_floor2',
                kind: 'floor_slab',
                x: 84.0, baseY: 3.35, z: 34.0,
                width: 19.0, height: 0.25, depth: 22.0,
                matKey: 'weathered_conc', material: M.weatheredConcrete, surfaceType: 'concrete'
            });
            this._buildBoxStaircase('ruins_se_ramp', 80.5, 0.0, 41.5, 3.2, 3.6, 6.4, 12, '-z', 'weathered_conc', M.weatheredConcrete, 'concrete');
            addJaggedRuinedWall('ruins_se_f2_w', 74.75, 3.6, 34.0, 22.0, 1.55, 0.45, false, 'sandstone', M.sandstonePlaster, 46);
            addRubblePile(73.2, 34.5, 3.5, 1.3, 47);

            // ----------------------------------------------------------------
            // 5. 東北區：工業倉儲與鐵皮廠房廢墟（X: 74~94, Z: 64~88）
            // ----------------------------------------------------------------
            addJaggedRuinedWall('ruins_ne_e', 93.75, 0, 76.0, 24.0, 4.8, 0.5, false, 'weathered_conc', M.weatheredConcrete, 51);
            addJaggedRuinedWall('ruins_ne_n', 84.0, 0, 87.75, 20.0, 4.6, 0.5, true, 'weathered_conc', M.weatheredConcrete, 52);
            addJaggedRuinedWall('ruins_ne_s1', 88.5, 0, 64.25, 11.0, 3.6, 0.5, true, 'weathered_conc', M.weatheredConcrete, 53);
            addJaggedRuinedWall('ruins_ne_w1', 74.25, 0, 81.0, 13.0, 3.6, 0.5, false, 'rusted_corr', M.rustedCorrugated, 54);
            addJaggedRuinedWall('ruins_ne_w2', 74.25, 0, 68.5, 9.0, 3.6, 0.5, false, 'rusted_corr', M.rustedCorrugated, 55);

            this._registerElement({
                id: 'ruins_ne_catwalk',
                kind: 'floor_slab',
                x: 84.0, baseY: 3.35, z: 77.0,
                width: 18.0, height: 0.25, depth: 20.0,
                matKey: 'dark_conc', material: M.darkConcrete, surfaceType: 'concrete'
            });
            this._buildBoxStaircase('ruins_ne_stair', 90.0, 0.0, 70.0, 2.8, 3.6, 6.0, 12, '+z', 'dark_conc', M.darkConcrete, 'steel');
            addJaggedRuinedWall('ruins_ne_f2_w', 75.25, 3.6, 77.0, 20.0, 1.5, 0.4, false, 'rusted_corr', M.rustedCorrugated, 56);
            addRubblePile(73.5, 64.5, 3.6, 1.4, 57);

            // ----------------------------------------------------------------
            // 6. 中央主幹道與砲擊廣場戰術掩體（裝甲車殘骸、護欄、彈坑瓦礫）
            // ----------------------------------------------------------------
            addWreckedVehicle('ruins_apc_south', 51.5, 33.0, 0.42);
            addWreckedVehicle('ruins_apc_north', 59.0, 75.0, -0.55);

            addJerseyBarriers('ruins_jb_s', 45.0, 22.0, 3.2, 0.4, 4, 0.12);
            addJerseyBarriers('ruins_jb_mid_w', 42.5, 49.0, 0.3, 3.1, 4, 1.48);
            addJerseyBarriers('ruins_jb_mid_e', 67.5, 49.0, -0.3, 3.1, 4, -1.48);
            addJerseyBarriers('ruins_jb_n', 56.0, 88.0, 3.1, -0.3, 4, -0.10);

            addSandbagBunker('ruins_plaza_sb_1', 55.0, 52.0, 4.8, 0.85, 0.05);
            addSandbagBunker('ruins_plaza_sb_2', 55.0, 60.0, 4.8, 0.85, 3.08);
            addRubblePile(55.0, 56.0, 4.2, 0.95, 61);
            addRubblePile(44.0, 62.0, 2.8, 1.05, 62);
            addRubblePile(66.0, 48.0, 2.8, 1.05, 63);

            this.spawnPoints = [
                { x: 55.0, y: 0.0, z: 98.0, sector: 'ruins_main_avenue' },
                { x: 42.0, y: 0.0, z: 92.0, sector: 'ruins_main_avenue' },
                { x: 68.0, y: 0.0, z: 92.0, sector: 'ruins_main_avenue' },
                { x: 26.0, y: 0.0, z: 76.0, sector: 'ruins_collapsed_apartment' },
                { x: 84.0, y: 0.0, z: 76.0, sector: 'ruins_collapsed_apartment' },
                { x: 26.0, y: 3.6, z: 76.0, sector: 'ruins_collapsed_apartment' },
                { x: 84.0, y: 3.6, z: 76.0, sector: 'ruins_collapsed_apartment' },
                { x: 26.0, y: 0.0, z: 34.0, sector: 'ruins_collapsed_apartment' },
                { x: 84.0, y: 0.0, z: 34.0, sector: 'ruins_collapsed_apartment' },
                { x: 55.0, y: 0.0, z: 58.0, sector: 'ruins_bombed_plaza' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // 10C. 必做核心：【黑色行動戰術評估靶場】（60 × 80，6 × 8 網格）
        // ====================================================================

        _buildBlackOpsTacticalRange() {
            const THREE = global.THREE;
            const M = this._createTacticalRangeMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(6, 8, 10.0, 'firing_range');

            const W = 60.0;
            const D = 80.0;
            const H = 7.2;
            const T = 0.4;

            // 全封閉地坪、天花板與外圍 0.4 單位厚牆體
            this._registerElement({
                id: 'botr_ceiling', kind: 'ceiling',
                x: W * 0.5, baseY: H, z: D * 0.5, width: W + T * 2, height: 0.4, depth: D + T * 2,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_wall_west', kind: 'perimeter_wall',
                x: -T * 0.5, baseY: 0, z: D * 0.5, width: T, height: H, depth: D + T * 2,
                matKey: 'dark_wall', material: M.darkWall, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_wall_east', kind: 'perimeter_wall',
                x: W + T * 0.5, baseY: 0, z: D * 0.5, width: T, height: H, depth: D + T * 2,
                matKey: 'dark_wall', material: M.darkWall, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_wall_north_z80', kind: 'perimeter_wall',
                x: W * 0.5, baseY: 0, z: D + T * 0.5, width: W, height: H, depth: T,
                matKey: 'dark_wall', material: M.darkWall, surfaceType: 'concrete'
            });
            // Z = 0 南牆（[1,0] 處留寬 2.4 × 高 2.4 雙開防爆氣密門洞，中心 X = 15.0）
            this._registerElement({
                id: 'botr_wall_south_left', kind: 'perimeter_wall',
                x: 6.9, baseY: 0, z: -T * 0.5, width: 13.8, height: H, depth: T,
                matKey: 'dark_wall', material: M.darkWall, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_wall_south_right', kind: 'perimeter_wall',
                x: 38.1, baseY: 0, z: -T * 0.5, width: 43.8, height: H, depth: T,
                matKey: 'dark_wall', material: M.darkWall, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_blast_door_lintel', kind: 'door_lintel',
                x: 15.0, baseY: 2.4, z: -T * 0.5, width: 2.4, height: H - 2.4, depth: T,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });

            // 一、西側：主射擊長廊區（X: 0~20, Z: 0~80）
            // [0,0] 靠西牆長 8 × 寬 1.2 改槍台 + 武器測試箱 + 電子顯示屏 + 冷白 LED 模組化槍架
            this._registerElement({
                id: 'botr_workbench_0_0', kind: 'gun_workbench',
                x: 0.8, baseY: 0, z: 5.0, width: 1.2, height: 0.95, depth: 8.0,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            batch.addBox('ammo_green', M.ammoGreen, 0.75, 1.12, 2.6, 0.7, 0.34, 1.1);
            batch.addBox('ammo_green', M.ammoGreen, 0.75, 1.12, 4.4, 0.7, 0.34, 1.1);
            batch.addBox('matte_steel', M.matteSteel, 0.75, 1.32, 6.8, 0.14, 0.55, 0.95);
            batch.addBox('cold_white', M.lightColdWhite, 0.83, 1.32, 6.8, 0.04, 0.46, 0.86);
            batch.addBox('cold_white', M.lightColdWhite, 0.22, 1.9, 5.0, 0.04, 1.2, 6.4);
            batch.addBox('matte_steel', M.matteSteel, 0.27, 1.9, 5.0, 0.08, 1.05, 6.1);

            // [1,0] 雙開防爆氣密門門葉、綠色彈藥補給箱與急救包掛架
            batch.addBox('matte_steel', M.matteSteel, 14.38, 1.2, 0.02, 1.16, 2.36, 0.14);
            batch.addBox('matte_steel', M.matteSteel, 15.62, 1.2, 0.02, 1.16, 2.36, 0.14);
            this._registerElement({
                id: 'botr_ammo_crate_1_0', kind: 'ammo_crate',
                x: 17.4, baseY: 0, z: 1.1, width: 1.4, height: 0.9, depth: 0.9,
                matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel'
            });
            batch.addBox('beacon_red', M.beaconRed, 18.8, 1.45, 0.32, 0.55, 0.65, 0.25);

            // [0,1] & [1,1] 沿 Z = 15 橫向 4 個標準射擊隔間（寬 4.0）
            const laneCentersX = [3.5, 7.5, 11.5, 15.5];
            const dividerXs = [1.5, 5.5, 9.5, 13.5, 17.5];
            for (let i = 0; i < dividerXs.length; i++) {
                this._registerElement({
                    id: 'botr_stall_steel_' + i, kind: 'stall_divider',
                    x: dividerXs[i], baseY: 0, z: 15.0, width: 0.2, height: 1.4, depth: 2.2,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                });
                this._registerElement({
                    id: 'botr_stall_glass_' + i, kind: 'stall_glass',
                    x: dividerXs[i], baseY: 1.4, z: 15.0, width: 0.08, height: 1.0, depth: 2.2,
                    matKey: 'glass_bp', material: M.glassBulletproof, surfaceType: 'glass',
                    blocksMovement: true, blocksBullets: false
                });
            }
            for (let i = 0; i < laneCentersX.length; i++) {
                const lx = laneCentersX[i];
                this._registerElement({
                    id: 'botr_shooting_desk_' + i, kind: 'shooting_desk',
                    x: lx, baseY: 0, z: 15.4, width: 3.7, height: 1.0, depth: 1.0,
                    matKey: 'rubber', material: M.rubberBlack, surfaceType: 'rubber'
                });
                batch.addBox('matte_steel', M.matteSteel, lx + 1.45, 1.06, 15.35, 0.36, 0.12, 0.42);
                batch.addBox('beacon_green', M.beaconGreen, lx + 1.4, 1.13, 15.26, 0.08, 0.04, 0.08);
                batch.addBox('beacon_red', M.beaconRed, lx + 1.5, 1.13, 15.44, 0.08, 0.04, 0.08);
            }

            // [0,2] ~ [1,6] 50 公尺核心射擊靶道區（Z: 20~70）
            const distMarksZ = [20, 30, 40, 50, 60];
            for (let i = 0; i < distMarksZ.length; i++) {
                batch.addBox('line_white', M.lineWhite, 10.0, 0.012, distMarksZ[i], 19.2, 0.02, 0.24);
            }
            batch.addBox('acoustic', M.acousticFoam, 0.1, 3.6, 45.0, 0.16, 6.4, 50.0);
            batch.addBox('acoustic', M.acousticFoam, 19.7, 3.6, 45.0, 0.16, 6.4, 50.0);
            for (let z = 20.0; z <= 70.0; z += 5.0) {
                batch.addBox('warm_amber', M.lightWarmAmber, 0.2, 3.6, z, 0.08, 5.2, 0.16);
                batch.addBox('warm_amber', M.lightWarmAmber, 19.6, 3.6, z, 0.08, 5.2, 0.16);
            }
            const railTargetsZ = [28.0, 38.0, 48.0, 62.0];
            for (let i = 0; i < laneCentersX.length; i++) {
                const lx = laneCentersX[i];
                batch.addBox('matte_steel', M.matteSteel, lx, H - 0.18, 45.0, 0.22, 0.28, 54.0);
                batch.addBox('silver_steel', M.silverSteel, lx, 4.6, railTargetsZ[i], 0.06, 4.8, 0.06);
                this._registerElement({
                    id: 'botr_rail_target_' + i, kind: 'tactical_target',
                    x: lx, baseY: 1.1, z: railTargetsZ[i], width: 0.65, height: 1.45, depth: 0.08,
                    matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'paper',
                    blocksMovement: false, blocksBullets: true
                });
            }
            for (let z = 22.0; z <= 68.0; z += 8.0) {
                this._registerElement({
                    id: 'botr_baffle_' + Math.round(z), kind: 'ricochet_baffle',
                    x: 10.0, baseY: H - 1.35, z: z, width: 19.2, height: 1.25, depth: 0.5,
                    rotX: Math.PI / 6,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel',
                    blocksMovement: false, blocksBullets: true
                });
            }
            // [0,3]（25m處）與 [1,5]（45m處）電動翻轉抗彈鋼板人形靶
            this._registerElement({
                id: 'botr_popup_steel_25m', kind: 'armor_steel_target',
                x: 5.5, baseY: 0.0, z: 40.0, width: 0.72, height: 1.55, depth: 0.14,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_popup_steel_45m', kind: 'armor_steel_target',
                x: 13.5, baseY: 0.0, z: 60.0, width: 0.72, height: 1.55, depth: 0.14,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });

            // [0,7] & [1,7] 貼 Z = 80 向下傾斜 45 度吸彈斜坡（高 4.0）+ 紅色警示燈 + 排煙風機格柵
            this._registerElement({
                id: 'botr_bullet_trap_slope', kind: 'bullet_backstop',
                x: 10.0, baseY: 0.0, z: 78.2, width: 19.6, height: 4.0, depth: 2.8,
                rotX: Math.PI * 0.25,
                matKey: 'rubber', material: M.rubberBlack, surfaceType: 'steel'
            });
            batch.addBox('beacon_red', M.beaconRed, 10.0, 5.2, 79.4, 0.45, 0.45, 0.45);
            batch.addBox('silver_steel', M.silverSteel, 17.5, 5.5, 79.6, 3.2, 2.2, 0.3);

            // 二、中央通道與觀察走廊區（X: 20~30, Z: 0~80）
            this._registerElement({
                id: 'botr_corridor_west_wall', kind: 'soundproof_wall',
                x: 20.0, baseY: 0, z: 40.0, width: T, height: H, depth: D,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });

            // [2,0] & [2,1] 戰術簡報與控制室
            this._registerElement({
                id: 'botr_ctrl_south_sill', kind: 'control_wall',
                x: 25.0, baseY: 0, z: 20.0, width: 10.0, height: 1.0, depth: T,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_south_glass', kind: 'control_glass',
                x: 25.0, baseY: 1.0, z: 20.0, width: 7.6, height: 1.8, depth: 0.1,
                matKey: 'glass_bp', material: M.glassBulletproof, surfaceType: 'glass',
                blocksMovement: true, blocksBullets: false
            });
            this._registerElement({
                id: 'botr_ctrl_south_head', kind: 'control_wall',
                x: 25.0, baseY: 2.8, z: 20.0, width: 10.0, height: H - 2.8, depth: T,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_0_a', kind: 'control_wall',
                x: 30.0, baseY: 0, z: 2.2, width: T, height: H, depth: 4.4,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_0_lintel', kind: 'door_lintel',
                x: 30.0, baseY: 2.2, z: 5.0, width: T, height: H - 2.2, depth: 1.2,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_0_b', kind: 'control_wall',
                x: 30.0, baseY: 0, z: 7.8, width: T, height: H, depth: 4.4,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_1_sill', kind: 'control_wall',
                x: 30.0, baseY: 0, z: 15.0, width: T, height: 1.0, depth: 10.0,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_1_glass', kind: 'control_glass',
                x: 30.0, baseY: 1.0, z: 15.0, width: 0.1, height: 1.6, depth: 8.8,
                matKey: 'glass_bp', material: M.glassBulletproof, surfaceType: 'glass',
                blocksMovement: true, blocksBullets: false
            });
            this._registerElement({
                id: 'botr_ctrl_east_2_1_head', kind: 'control_wall',
                x: 30.0, baseY: 2.6, z: 15.0, width: T, height: H - 2.6, depth: 10.0,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_console_main', kind: 'console_desk',
                x: 25.0, baseY: 0, z: 16.5, width: 5.2, height: 0.95, depth: 1.1,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_ctrl_sandtable', kind: 'tactical_sandtable',
                x: 25.0, baseY: 0, z: 8.0, width: 2.8, height: 0.9, depth: 2.0,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'steel'
            });
            batch.addBox('cold_white', M.lightColdWhite, 25.0, 0.93, 8.0, 2.4, 0.05, 1.6);

            // [2,2] ~ [2,5] 防彈玻璃中央觀察長廊（Z: 20~60）
            this._registerElement({
                id: 'botr_obs_east_sill', kind: 'obs_wall',
                x: 30.0, baseY: 0, z: 40.0, width: T, height: 1.0, depth: 40.0,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_obs_east_glass', kind: 'obs_glass',
                x: 30.0, baseY: 1.0, z: 40.0, width: 0.14, height: 1.6, depth: 39.2,
                matKey: 'glass_bp', material: M.glassBulletproof, surfaceType: 'glass',
                blocksMovement: true, blocksBullets: false
            });
            this._registerElement({
                id: 'botr_obs_east_head', kind: 'obs_wall',
                x: 30.0, baseY: 2.6, z: 40.0, width: T, height: H - 2.6, depth: 40.0,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            for (let z = 25.0; z <= 55.0; z += 10.0) {
                this._registerElement({
                    id: 'botr_bench_' + Math.round(z), kind: 'metal_bench',
                    x: 21.2, baseY: 0, z: z, width: 0.7, height: 0.48, depth: 2.4,
                    matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel'
                });
                batch.addBox('beacon_red', M.beaconRed, 20.32, 1.25, z + 2.4, 0.24, 0.75, 0.55);
            }

            // [2,6] & [2,7] CQB 模擬屋準備閘門區（Z: 60~80）
            this._registerElement({
                id: 'botr_gate_wall_a', kind: 'corridor_wall',
                x: 30.0, baseY: 0, z: 62.2, width: T, height: H, depth: 4.4,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_gate_wall_lintel', kind: 'door_lintel',
                x: 30.0, baseY: 2.2, z: 65.0, width: T, height: H - 2.2, depth: 1.2,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_gate_wall_b', kind: 'corridor_wall',
                x: 30.0, baseY: 0, z: 67.8, width: T, height: H, depth: 4.4,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            batch.addBox('beacon_red', M.beaconRed, 29.72, 2.55, 65.0, 0.14, 0.22, 0.45);
            batch.addBox('beacon_green', M.beaconGreen, 29.72, 2.55, 65.5, 0.14, 0.22, 0.22);
            this._registerElement({
                id: 'botr_flashbang_box', kind: 'supply_crate',
                x: 29.1, baseY: 0, z: 63.2, width: 0.9, height: 0.85, depth: 1.1,
                matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_turn_wall_s', kind: 'corridor_wall',
                x: 30.0, baseY: 0, z: 71.6, width: T, height: H, depth: 3.2,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            this._registerElement({
                id: 'botr_turn_wall_n', kind: 'corridor_wall',
                x: 30.0, baseY: 0, z: 78.4, width: T, height: H, depth: 3.2,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete'
            });
            batch.addCylinder('silver_steel', M.silverSteel, 21.0, 2.5, 79.0, 0.45, 0.45, 0.12, 16, Math.PI * 0.35, 0, Math.PI * 0.25);

            // 三、東側：CQB 室內近戰模擬屋（Killhouse，X: 30~60, Z: 0~50，高 3.0m 不封頂）
            const cqbH = 3.0;
            const addCqbWall = (id, x, z, w, d) => {
                this._registerElement({
                    id: 'botr_cqb_' + id, kind: 'cqb_wall',
                    x: x, baseY: 0, z: z, width: w, height: cqbH, depth: d,
                    matKey: 'plywood', material: M.plywood, surfaceType: 'wood'
                });
            };
            for (let x = 35.0; x <= 55.0; x += 10.0) {
                batch.addBox('matte_steel', M.matteSteel, x, 6.6, 25.0, 0.3, 0.3, 50.0);
                batch.addBox('cold_white', M.lightColdWhite, x, 6.35, 25.0, 0.45, 0.12, 46.0);
            }

            // [3,4], [4,4], [5,4] 入口玄關與 L 型走廊
            addCqbWall('foyer_s1', 33.0, 42.0, 6.0, T);
            addCqbWall('foyer_n1', 33.0, 48.0, 6.0, T);
            this._registerElement({
                id: 'botr_cqb_foyer_crate', kind: 'wood_cover',
                x: 34.4, baseY: 0, z: 45.0, width: 1.4, height: 1.2, depth: 1.4,
                matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood'
            });
            this._registerElement({
                id: 'botr_cqb_corner_target', kind: 'tactical_target',
                x: 35.6, baseY: 0, z: 47.2, width: 0.65, height: 1.5, depth: 0.1,
                matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'paper'
            });
            addCqbWall('hall_n_sill', 46.0, 48.0, 20.0, 1.0);
            addCqbWall('hall_n_head', 46.0, 48.0, 20.0, 0.8);
            addCqbWall('hall_n_p1', 38.0, 48.0, 4.0, T);
            addCqbWall('hall_n_p2', 46.0, 48.0, 4.0, T);
            addCqbWall('hall_n_p3', 53.0, 48.0, 2.0, T);
            this._registerElement({
                id: 'botr_cqb_tires', kind: 'tire_stack',
                x: 57.6, baseY: 0, z: 46.8, width: 1.8, height: 1.25, depth: 1.8,
                matKey: 'rubber', material: M.rubberBlack, surfaceType: 'rubber'
            });

            // [3,2], [4,2], [3,3], [4,3] 中央客廳與雙門交火室
            addCqbWall('living_s_w', 35.0, 40.0, 10.0, T);
            addCqbWall('living_s_e', 44.0, 40.0, 6.0, T);
            addCqbWall('living_e_wall', 50.0, 30.0, T, 20.0);
            this._registerElement({
                id: 'botr_cqb_sofa', kind: 'sofa_cover',
                x: 34.0, baseY: 0, z: 34.0, width: 2.6, height: 0.85, depth: 1.1,
                matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'wood'
            });
            this._registerElement({
                id: 'botr_cqb_coffee_table', kind: 'table_cover',
                x: 34.0, baseY: 0, z: 31.8, width: 1.8, height: 0.55, depth: 0.9,
                matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood'
            });
            this._registerElement({
                id: 'botr_cqb_hostage_target', kind: 'hostage_target',
                x: 36.2, baseY: 0, z: 36.4, width: 0.65, height: 1.55, depth: 0.1,
                matKey: 'target_hostage', material: M.targetHostage, surfaceType: 'paper'
            });
            this._registerElement({
                id: 'botr_cqb_masked_enemy', kind: 'tactical_target',
                x: 37.0, baseY: 0, z: 36.6, width: 0.65, height: 1.55, depth: 0.1,
                matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'paper'
            });
            addCqbWall('double_door_w', 35.0, 30.0, 10.0, T);
            addCqbWall('double_door_c', 45.0, 30.0, 4.0, T);
            this._registerElement({
                id: 'botr_cqb_bookshelf', kind: 'bookshelf_cover',
                x: 45.0, baseY: 0, z: 28.4, width: 2.2, height: 1.8, depth: 0.6,
                matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood'
            });

            // [5,2] & [5,3] 東側狙擊長廊與高 1.8（6 階台階）鋼結構二層觀察平台（X: 53~59, Z: 28~36，精準覆蓋 09 出生點 (54, 1.8, 32)）
            this._registerElement({
                id: 'botr_cqb_platform_deck', kind: 'steel_platform',
                x: 56.0, baseY: 1.65, z: 32.0, width: 6.0, height: 0.15, depth: 8.0,
                matKey: 'grate_steel', material: M.grateSteel, surfaceType: 'steel'
            });
            this._registerElement({
                id: 'botr_cqb_platform_rail', kind: 'steel_rail',
                x: 53.1, baseY: 1.8, z: 32.0, width: 0.12, height: 1.1, depth: 8.0,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel',
                blocksMovement: true, blocksBullets: false
            });
            this._buildBoxStaircase('botr_cqb_plat_stair', 56.0, 0.0, 37.5, 2.2, 1.8, 3.0, 6, '-z', 'matte_steel', M.matteSteel, 'steel');

            // [3,0]~[5,1] 北側終點清剿區與撤離走廊
            addCqbWall('north_zone_s', 42.0, 20.0, 24.0, T);
            for (let i = 0; i < 4; i++) {
                const dx = 33.5 + i * 4.2;
                this._registerElement({
                    id: 'botr_office_desk_' + i, kind: 'office_cubicle',
                    x: dx, baseY: 0, z: 14.5, width: 2.4, height: 1.3, depth: 1.6,
                    matKey: 'plywood', material: M.plywood, surfaceType: 'wood'
                });
            }
            addCqbWall('obj_room_w', 50.0, 14.0, T, 8.0);
            this._registerElement({
                id: 'botr_objective_intel_box', kind: 'objective_bomb',
                x: 55.0, baseY: 0, z: 15.0, width: 1.1, height: 0.85, depth: 0.8,
                matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
            });
            batch.addBox('beacon_red', M.beaconRed, 55.0, 0.92, 15.0, 0.35, 0.12, 0.25);
            addCqbWall('extract_corridor_wall', 47.0, 6.0, 26.0, T);

            // 四、東南側：身法與障礙極限測試場（X: 30~60, Z: 50~80）
            const beamHeights = [1.3, 1.0, 0.6];
            const laneBaseXs = [35.0, 45.0, 55.0];
            for (let i = 0; i < 3; i++) {
                const bx = laneBaseXs[i];
                const bh = beamHeights[i];
                this._registerElement({
                    id: 'botr_agility_post_l_' + i, kind: 'agility_post',
                    x: bx - 1.65, baseY: 0, z: 55.0, width: 0.3, height: 2.6, depth: 0.6,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                });
                this._registerElement({
                    id: 'botr_agility_post_r_' + i, kind: 'agility_post',
                    x: bx + 1.65, baseY: 0, z: 55.0, width: 0.3, height: 2.6, depth: 0.6,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                });
                this._registerElement({
                    id: 'botr_agility_beam_' + i, kind: 'slide_beam',
                    x: bx, baseY: bh, z: 55.0, width: 3.0, height: 0.35, depth: 0.5,
                    matKey: 'warm_amber', material: M.lightWarmAmber, surfaceType: 'steel'
                });
            }

            const climbHeights = [1.1, 1.8, 2.4];
            for (let i = 0; i < 3; i++) {
                const cx = laneBaseXs[i];
                this._registerElement({
                    id: 'botr_vault_wall_' + i, kind: 'vault_wall',
                    x: cx, baseY: 0, z: 65.0, width: 4.2, height: climbHeights[i], depth: 0.45,
                    matKey: 'concrete', material: M.concrete, surfaceType: 'concrete'
                });
            }
            this._registerElement({
                id: 'botr_hang_pistol_target', kind: 'tactical_target',
                x: 55.0, baseY: 1.5, z: 68.5, width: 0.6, height: 1.2, depth: 0.1,
                matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'paper'
            });

            // [3,7] ~ [5,7] 階梯與斜坡步態測試台（寬 12 × 高 3.6 雙向測試台）
            this._registerElement({
                id: 'botr_gait_platform_top', kind: 'gait_platform',
                x: 46.0, baseY: 0.0, z: 75.0, width: 6.0, height: 3.6, depth: 8.0,
                matKey: 'concrete', material: M.concrete, surfaceType: 'concrete'
            });
            const rampSpanX = 3.6 / Math.tan((25.0 * Math.PI) / 180.0);
            this._registerElement({
                id: 'botr_gait_ramp_west', kind: 'gait_ramp',
                x: 43.0 - rampSpanX * 0.5, baseY: 0.0, z: 75.0,
                width: rampSpanX, height: 3.6, depth: 6.0,
                surfaceType: 'rubber',
                skipVisual: true,
                ramp: { axis: 'x', start: 43.0 - rampSpanX, end: 43.0, startY: 0.0, endY: 3.6 }
            });
            const rampHyp = Math.hypot(rampSpanX, 3.6);
            const rampGeo = new THREE.BoxGeometry(rampHyp, 0.24, 6.0);
            this._disposables.push(rampGeo);
            const rampMesh = new THREE.Mesh(rampGeo, M.rubberBlack);
            rampMesh.position.set(43.0 - rampSpanX * 0.5, 1.8, 75.0);
            rampMesh.rotation.z = Math.atan2(3.6, rampSpanX);
            rampMesh.castShadow = true;
            rampMesh.receiveShadow = true;
            this.rootGroup.add(rampMesh);

            this._buildBoxStaircase('botr_gait_scissor_east', 51.7, 0.0, 75.0, 6.0, 3.6, 5.4, 18, '-x', 'concrete_dark', M.concreteDark, 'concrete');
            this._registerElement({
                id: 'botr_gait_top_target', kind: 'tactical_target',
                x: 46.0, baseY: 3.6, z: 78.4, width: 0.7, height: 1.5, depth: 0.1,
                matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'paper'
            });

            this.spawnPoints = [
                { x: 35.0, y: 0.0, z: 45.0, sector: 'range_cqb_killhouse' },
                { x: 52.0, y: 0.0, z: 45.0, sector: 'range_cqb_killhouse' },
                { x: 36.0, y: 0.0, z: 34.0, sector: 'range_cqb_killhouse' },
                { x: 46.0, y: 0.0, z: 24.0, sector: 'range_cqb_killhouse' },
                { x: 54.0, y: 1.8, z: 32.0, sector: 'range_cqb_killhouse' },
                { x: 36.0, y: 0.0, z: 14.0, sector: 'range_cqb_killhouse' },
                { x: 54.0, y: 0.0, z: 14.0, sector: 'range_cqb_killhouse' },
                { x: 45.0, y: 0.0, z: 55.0, sector: 'range_agility_course' },
                { x: 45.0, y: 0.0, z: 65.0, sector: 'range_agility_course' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // ====================================================================
        // 10D. 地圖一：【極地數據中心：零度伺服器機房】（100 × 100，10 × 10 網格）
        // ====================================================================

        _buildZeroDegreeServerVault() {
            const THREE = global.THREE;
            const M = this._createTacticalRangeMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(10, 10, 10.0, 'zero_degree_server_vault');

            const W = 100.0;
            const D = 100.0;
            const H = 7.2;
            const MEZZ_Y = 3.6;

            this._registerElement({ id: 'zdsv_ceil', kind: 'ceiling', x: 50.0, baseY: H, z: 50.0, width: W, height: 0.4, depth: D, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'zdsv_wall_w', kind: 'wall', x: -0.2, baseY: 0, z: 50.0, width: 0.4, height: H, depth: D, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'zdsv_wall_e', kind: 'wall', x: 100.2, baseY: 0, z: 50.0, width: 0.4, height: H, depth: D, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'zdsv_wall_s', kind: 'wall', x: 50.0, baseY: 0, z: -0.2, width: W, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'zdsv_wall_n', kind: 'wall', x: 50.0, baseY: 0, z: 100.2, width: W, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });

            // 1. 中央核心反應冷卻井（Grid [4,4], [5,4], [4,5], [5,5]）
            batch.addCylinder('liquid_n2', M.liquidNitrogen, 50.0, 3.6, 50.0, 6.0, 6.0, H, 8);
            this._registerElement({
                id: 'zdsv_core_cryo_col', kind: 'cryo_core',
                x: 50.0, baseY: 0, z: 50.0, width: 11.2, height: H, depth: 11.2,
                matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'glass', skipVisual: true
            });
            const railDirs = [[50, 42.4, 9.0, 0.2], [50, 57.6, 9.0, 0.2], [42.4, 50, 0.2, 9.0], [57.6, 50, 0.2, 9.0]];
            for (let i = 0; i < railDirs.length; i++) {
                this._registerElement({
                    id: 'zdsv_core_rail_' + i, kind: 'guard_rail',
                    x: railDirs[i][0], baseY: 0, z: railDirs[i][1], width: railDirs[i][2], height: 1.1, depth: railDirs[i][3],
                    matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel',
                    blocksMovement: true, blocksBullets: false
                });
            }
            const corePillars = [[41.5, 41.5], [58.5, 41.5], [41.5, 58.5], [58.5, 58.5]];
            for (let i = 0; i < 4; i++) {
                batch.addCylinder('concrete_dark', M.concreteDark, corePillars[i][0], 3.6, corePillars[i][1], 0.6, 0.6, H, 12);
                this._registerElement({
                    id: 'zdsv_core_pillar_' + i, kind: 'pillar',
                    x: corePillars[i][0], baseY: 0, z: corePillars[i][1], width: 1.2, height: H, depth: 1.2,
                    matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete', skipVisual: true
                });
            }

            // 2. 西側與東側主伺服器陣列區（Grid [1~3, 2~7] & [6~8, 2~7]）
            const serverCols = [1, 2, 3, 6, 7, 8];
            for (let ci = 0; ci < serverCols.length; ci++) {
                const gx = serverCols[ci];
                for (let gz = 2; gz <= 7; gz++) {
                    const cx = gx * 10.0 + 5.0;
                    const cz = gz * 10.0 + 5.0;
                    const isDoghole = (gx === 2 && gz === 3) || (gx === 7 && gz === 6) || (gx === 3 && gz === 6) || (gx === 6 && gz === 3);
                    const rackDepth = isDoghole ? 4.0 : 8.0;
                    const rackZ = isDoghole ? (cz - 2.0) : cz;

                    this._registerElement({
                        id: 'zdsv_rack_w_' + gx + '_' + gz, kind: 'server_rack',
                        x: cx - 2.5, baseY: 0, z: rackZ, width: 1.2, height: 2.8, depth: rackDepth,
                        matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                    });
                    this._registerElement({
                        id: 'zdsv_rack_e_' + gx + '_' + gz, kind: 'server_rack',
                        x: cx + 2.5, baseY: 0, z: rackZ, width: 1.2, height: 2.8, depth: rackDepth,
                        matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                    });
                    if (isDoghole) {
                        this._registerElement({
                            id: 'zdsv_cart_' + gx + '_' + gz, kind: 'maint_cart',
                            x: cx, baseY: 0, z: cz + 2.4, width: 1.4, height: 1.05, depth: 1.0,
                            matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel'
                        });
                    }
                }
            }

            // 3. 二層高空鋼格柵維修天橋網（Y = 3.6，完全對齊 09 號模組 getSurfaceHeightAt 範圍）
            const catwalkRects = [
                { id: 'cw_west', x: 25.0, z: 50.0, w: 2.4, d: 80.0 },
                { id: 'cw_east', x: 75.0, z: 50.0, w: 2.4, d: 80.0 },
                { id: 'cw_south', x: 50.0, z: 25.0, w: 47.6, d: 2.4 },
                { id: 'cw_north', x: 50.0, z: 75.0, w: 47.6, d: 2.4 }
            ];
            for (let i = 0; i < catwalkRects.length; i++) {
                const cw = catwalkRects[i];
                this._registerElement({
                    id: 'zdsv_' + cw.id, kind: 'catwalk_deck',
                    x: cw.x, baseY: MEZZ_Y - 0.15, z: cw.z, width: cw.w, height: 0.15, depth: cw.d,
                    matKey: 'grate_steel', material: M.grateSteel, surfaceType: 'steel'
                });
            }
            this._buildBoxStaircase('zdsv_stair_sw', 18.0, 0.0, 15.0, 2.2, MEZZ_Y, 6.0, 18, '+x', 'silver_steel', M.silverSteel, 'steel');
            this._buildBoxStaircase('zdsv_stair_se', 82.0, 0.0, 15.0, 2.2, MEZZ_Y, 6.0, 18, '-x', 'silver_steel', M.silverSteel, 'steel');
            this._buildBoxStaircase('zdsv_stair_nw', 18.0, 0.0, 85.0, 2.2, MEZZ_Y, 6.0, 18, '+x', 'silver_steel', M.silverSteel, 'steel');
            this._buildBoxStaircase('zdsv_stair_ne', 82.0, 0.0, 85.0, 2.2, MEZZ_Y, 6.0, 18, '-x', 'silver_steel', M.silverSteel, 'steel');

            // 4. 南北兩端出生點與安檢大廳（Grid [0~9, 0] & [0~9, 9]）
            const lobbyZs = [10.0, 90.0];
            for (let li = 0; li < lobbyZs.length; li++) {
                const lz = lobbyZs[li];
                this._registerElement({ id: 'zdsv_lobby_wall_l_' + li, kind: 'lobby_wall', x: 22.0, baseY: 0, z: lz, width: 32.0, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });
                this._registerElement({ id: 'zdsv_lobby_wall_r_' + li, kind: 'lobby_wall', x: 78.0, baseY: 0, z: lz, width: 32.0, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });
                for (let ux = 14.0; ux <= 34.0; ux += 10.0) {
                    this._registerElement({ id: 'zdsv_ups_w_' + li + '_' + ux, kind: 'ups_cabinet', x: ux, baseY: 0, z: lz + (li === 0 ? -4.5 : 4.5), width: 3.2, height: 2.2, depth: 1.4, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                    this._registerElement({ id: 'zdsv_ups_e_' + li + '_' + ux, kind: 'ups_cabinet', x: 100.0 - ux, baseY: 0, z: lz + (li === 0 ? -4.5 : 4.5), width: 3.2, height: 2.2, depth: 1.4, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                }
            }

            // 5. 東西最外側管線維修暗廊（Grid [0, 1~8] & [9, 1~8]）
            this._registerElement({ id: 'zdsv_pipe_wall_w', kind: 'corridor_wall', x: 6.0, baseY: 0, z: 50.0, width: 0.4, height: H, depth: 76.0, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'zdsv_pipe_wall_e', kind: 'corridor_wall', x: 94.0, baseY: 0, z: 50.0, width: 0.4, height: H, depth: 76.0, matKey: 'concrete_dark', material: M.concreteDark });
            for (let z = 15.0; z <= 85.0; z += 10.0) {
                this._registerElement({ id: 'zdsv_ibeam_w_' + z, kind: 'cover_pillar', x: 1.2, baseY: 0, z: z, width: 0.8, height: H, depth: 0.8, matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel' });
                this._registerElement({ id: 'zdsv_ibeam_e_' + z, kind: 'cover_pillar', x: 98.8, baseY: 0, z: z, width: 0.8, height: H, depth: 0.8, matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel' });
            }

            this.spawnPoints = [
                { x: 50.0, y: 0.0, z: 92.0, sector: 'server_security_lobby' },
                { x: 25.0, y: 0.0, z: 92.0, sector: 'server_security_lobby' },
                { x: 75.0, y: 0.0, z: 92.0, sector: 'server_security_lobby' },
                { x: 5.0,  y: 0.0, z: 50.0, sector: 'server_pipe_corridor' },
                { x: 95.0, y: 0.0, z: 50.0, sector: 'server_pipe_corridor' },
                { x: 36.0, y: 0.0, z: 50.0, sector: 'server_cooling_core' },
                { x: 64.0, y: 0.0, z: 50.0, sector: 'server_cooling_core' },
                { x: 25.0, y: 3.6, z: 50.0, sector: 'server_upper_catwalk' },
                { x: 75.0, y: 3.6, z: 50.0, sector: 'server_upper_catwalk' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // ====================================================================
        // 10E. 地圖二：【暴雨貨運站：24號高架月台】（120 × 90，12 × 9 網格）
        // ====================================================================

        _buildPier24RainTerminal() {
            const THREE = global.THREE;
            const M = this._createTacticalRangeMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(12, 9, 10.0, 'pier_24_rain_terminal');

            const W = 120.0;
            const D = 90.0;

            this._registerElement({ id: 'p24_wall_w', kind: 'perimeter', x: -0.2, baseY: 0, z: 45.0, width: 0.4, height: 4.5, depth: D, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'p24_wall_e', kind: 'perimeter', x: 120.2, baseY: 0, z: 45.0, width: 0.4, height: 4.5, depth: D, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'p24_wall_s', kind: 'perimeter', x: 60.0, baseY: 0, z: -0.2, width: W, height: 6.4, depth: 0.4, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'p24_wall_n', kind: 'perimeter', x: 60.0, baseY: 0, z: 90.2, width: W, height: 4.5, depth: 0.4, matKey: 'concrete_dark', material: M.concreteDark });

            // 1. 中央雙軌貨運火車陣列（Grid [1~10, 3], [1~10, 4], [1~10, 5]）
            for (let c = 0; c < 5; c++) {
                const carX = 20.0 + c * 20.0;
                this._registerElement({
                    id: 'p24_train1_flatbed_' + c, kind: 'train_flatbed',
                    x: carX, baseY: 1.2, z: 35.0, width: 18.0, height: 0.35, depth: 3.2,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                });
                this._registerElement({ id: 'p24_train1_bogie_l_' + c, kind: 'train_bogie', x: carX - 7.4, baseY: 0, z: 35.0, width: 2.2, height: 1.2, depth: 2.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_train1_bogie_r_' + c, kind: 'train_bogie', x: carX + 7.4, baseY: 0, z: 35.0, width: 2.2, height: 1.2, depth: 2.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                const isRed = (c % 2 === 0);
                this._registerElement({
                    id: 'p24_train1_container_' + c, kind: 'train_container',
                    x: carX, baseY: 1.55, z: 35.0, width: 14.0, height: 2.6, depth: 2.6,
                    matKey: isRed ? 'target_enemy' : 'gantry_blue',
                    material: isRed ? M.targetEnemy : M.gantryBlue,
                    surfaceType: 'steel'
                });
            }
            for (let x = 18.0; x <= 102.0; x += 14.0) {
                this._registerElement({
                    id: 'p24_track_bollard_' + x, kind: 'track_cover',
                    x: x, baseY: 0, z: 45.0 + ((x % 28 === 0) ? 1.8 : -1.8), width: 2.4, height: 1.15, depth: 1.0,
                    matKey: 'concrete', material: M.concrete, surfaceType: 'concrete'
                });
            }
            for (let c = 0; c < 5; c++) {
                const carX = 20.0 + c * 20.0;
                this._registerElement({
                    id: 'p24_train2_flatbed_' + c, kind: 'train_flatbed',
                    x: carX, baseY: 1.2, z: 55.0, width: 18.0, height: 0.35, depth: 3.2,
                    matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel'
                });
                this._registerElement({ id: 'p24_train2_bogie_l_' + c, kind: 'train_bogie', x: carX - 7.4, baseY: 0, z: 55.0, width: 2.2, height: 1.2, depth: 2.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_train2_bogie_r_' + c, kind: 'train_bogie', x: carX + 7.4, baseY: 0, z: 55.0, width: 2.2, height: 1.2, depth: 2.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });

                const isEmptyFlatbed = (c === 1 || c === 3);
                if (isEmptyFlatbed) {
                    this._buildBoxStaircase('p24_train_ladder_' + c, carX, 0.0, 57.5, 1.4, 1.55, 2.0, 5, '-z', 'silver_steel', M.silverSteel, 'steel');
                } else {
                    this._registerElement({
                        id: 'p24_train2_container_' + c, kind: 'train_container',
                        x: carX, baseY: 1.55, z: 55.0, width: 14.0, height: 2.6, depth: 2.6,
                        matKey: (c % 2 === 0) ? 'gantry_blue' : 'target_enemy',
                        material: (c % 2 === 0) ? M.gantryBlue : M.targetEnemy,
                        surfaceType: 'steel'
                    });
                }
            }

            // 2. 北側 1 號有蓋裝卸月台與海關倉庫（對齊 09 號模組 X: 10~110, Z: 0~30 的 Y=1.2 高架基底）
            this._registerElement({
                id: 'p24_north_platform', kind: 'loading_platform',
                x: 60.0, baseY: 0, z: 15.0, width: 100.0, height: 1.2, depth: 30.0,
                matKey: 'concrete', material: M.concrete, surfaceType: 'concrete'
            });
            this._buildBoxStaircase('p24_plat_ramp_w', 8.0, 0.0, 25.0, 4.0, 1.2, 4.0, 6, '+x', 'concrete_dark', M.concreteDark, 'concrete');
            this._buildBoxStaircase('p24_plat_ramp_e', 112.0, 0.0, 25.0, 4.0, 1.2, 4.0, 6, '-x', 'concrete_dark', M.concreteDark, 'concrete');
            batch.addBox('corrugated', M.corrugated, 60.0, 7.2, 25.0, 102.0, 0.25, 11.0);
            for (let x = 15.0; x <= 105.0; x += 10.0) {
                this._registerElement({ id: 'p24_plat_col_' + x, kind: 'steel_column', x: x, baseY: 1.2, z: 28.8, width: 0.45, height: 6.0, depth: 0.45, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                if (x % 20 === 15) {
                    this._registerElement({ id: 'p24_cargo_pallet_' + x, kind: 'cargo_cover', x: x + 3.5, baseY: 1.2, z: 24.5, width: 2.2, height: 1.3, depth: 2.0, matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood' });
                }
            }
            const whXs = [30.0, 90.0];
            for (let wi = 0; wi < whXs.length; wi++) {
                const wx = whXs[wi];
                this._registerElement({ id: 'p24_wh_n_' + wi, kind: 'warehouse_wall', x: wx, baseY: 1.2, z: 1.0, width: 40.0, height: 5.2, depth: 0.4, matKey: 'corrugated', material: M.corrugated, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_wh_w_' + wi, kind: 'warehouse_wall', x: wx - 20.0, baseY: 1.2, z: 10.5, width: 0.4, height: 5.2, depth: 19.0, matKey: 'corrugated', material: M.corrugated, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_wh_e_' + wi, kind: 'warehouse_wall', x: wx + 20.0, baseY: 1.2, z: 10.5, width: 0.4, height: 5.2, depth: 19.0, matKey: 'corrugated', material: M.corrugated, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_wh_sl_' + wi, kind: 'warehouse_wall', x: wx - 12.0, baseY: 1.2, z: 20.0, width: 16.0, height: 5.2, depth: 0.4, matKey: 'corrugated', material: M.corrugated, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_wh_sr_' + wi, kind: 'warehouse_wall', x: wx + 12.0, baseY: 1.2, z: 20.0, width: 16.0, height: 5.2, depth: 0.4, matKey: 'corrugated', material: M.corrugated, surfaceType: 'steel' });
                batch.addBox('corrugated', M.corrugated, wx, 6.5, 10.5, 40.4, 0.25, 19.4);
            }

            // 3. 南側 2 號露天貨櫃堆場與高 14 巨型藍色龍門吊區（Grid [0~11, 6~8]）
            const truckXs = [26.0, 60.0, 94.0];
            for (let ti = 0; ti < truckXs.length; ti++) {
                this._registerElement({ id: 'p24_truck_cab_' + ti, kind: 'semi_truck', x: truckXs[ti] - 7.5, baseY: 0, z: 65.0, width: 3.4, height: 2.9, depth: 2.6, matKey: 'silver_steel', material: M.silverSteel, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_truck_box_' + ti, kind: 'semi_trailer', x: truckXs[ti] + 1.5, baseY: 1.1, z: 65.0, width: 12.0, height: 2.6, depth: 2.5, matKey: 'gantry_blue', material: M.gantryBlue, surfaceType: 'steel' });
            }
            for (let gx = 1; gx <= 10; gx += 2) {
                const cx = gx * 10.0 + 8.0;
                this._registerElement({ id: 'p24_yard_c1_' + gx, kind: 'yard_container', x: cx, baseY: 0, z: 75.0, width: 12.0, height: 2.6, depth: 2.5, matKey: 'target_enemy', material: M.targetEnemy, surfaceType: 'steel' });
                this._registerElement({ id: 'p24_yard_c2_' + gx, kind: 'yard_container', x: cx + 2.0, baseY: 0, z: 83.0, width: 12.0, height: 2.6, depth: 2.5, matKey: 'gantry_blue', material: M.gantryBlue, surfaceType: 'steel' });
                if (gx % 4 === 1) {
                    this._registerElement({ id: 'p24_yard_top_' + gx, kind: 'yard_container', x: cx, baseY: 2.6, z: 75.0, width: 12.0, height: 2.6, depth: 2.5, matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel' });
                }
            }
            const craneLegs = [[52.0, 62.0], [68.0, 62.0], [52.0, 88.0], [68.0, 88.0]];
            for (let i = 0; i < 4; i++) {
                this._registerElement({ id: 'p24_crane_leg_' + i, kind: 'gantry_leg', x: craneLegs[i][0], baseY: 0, z: craneLegs[i][1], width: 1.1, height: 14.0, depth: 1.1, matKey: 'gantry_blue', material: M.gantryBlue, surfaceType: 'steel' });
            }
            this._registerElement({ id: 'p24_crane_bridge', kind: 'gantry_bridge', x: 60.0, baseY: 13.2, z: 75.0, width: 18.0, height: 0.8, depth: 28.0, matKey: 'gantry_blue', material: M.gantryBlue, surfaceType: 'steel' });
            this._buildBoxStaircase('p24_crane_access', 50.8, 0.0, 75.0, 1.2, 14.0, 12.0, 35, '+z', 'silver_steel', M.silverSteel, 'steel');

            // 4. 東西兩端碼頭轉運廣場（Grid [0, 0~8] & [11, 0~8]）
            for (let z = 15.0; z <= 75.0; z += 15.0) {
                this._registerElement({ id: 'p24_jersey_w_' + z, kind: 'jersey_barrier', x: 5.0, baseY: 0, z: z, width: 1.2, height: 1.1, depth: 4.0, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
                this._registerElement({ id: 'p24_jersey_e_' + z, kind: 'jersey_barrier', x: 115.0, baseY: 0, z: z, width: 1.2, height: 1.1, depth: 4.0, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
            }

            this.spawnPoints = [
                { x: 114.0, y: 0.0, z: 45.0, sector: 'pier_terminal_plaza' },
                { x: 114.0, y: 0.0, z: 20.0, sector: 'pier_terminal_plaza' },
                { x: 114.0, y: 0.0, z: 72.0, sector: 'pier_terminal_plaza' },
                { x: 60.0,  y: 0.0, z: 45.0, sector: 'pier_dual_rail_yard' },
                { x: 35.0,  y: 1.2, z: 22.0, sector: 'pier_north_platform_warehouse' },
                { x: 85.0,  y: 1.2, z: 22.0, sector: 'pier_north_platform_warehouse' },
                { x: 40.0,  y: 0.0, z: 75.0, sector: 'pier_south_container_gantry' },
                { x: 80.0,  y: 0.0, z: 75.0, sector: 'pier_south_container_gantry' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // ====================================================================
        // 10F. 地圖三：【廢棄電視台演播廳：午夜頻道】（110 × 110，11 × 11 網格）
        // ====================================================================

        _buildMidnightBroadcastStudio() {
            const THREE = global.THREE;
            const M = this._createTacticalRangeMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(11, 11, 10.0, 'midnight_broadcast_studio');

            const W = 110.0;
            const D = 110.0;
            const H = 7.2;

            this._registerElement({ id: 'mbs_ceil', kind: 'ceiling', x: 55.0, baseY: H, z: 55.0, width: W, height: 0.4, depth: D, matKey: 'concrete_dark', material: M.concreteDark });
            this._registerElement({ id: 'mbs_wall_w', kind: 'wall', x: -0.2, baseY: 0, z: 55.0, width: 0.4, height: H, depth: D, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'mbs_wall_e', kind: 'wall', x: 110.2, baseY: 0, z: 55.0, width: 0.4, height: H, depth: D, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'mbs_wall_s', kind: 'wall', x: 55.0, baseY: 0, z: -0.2, width: W, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });
            this._registerElement({ id: 'mbs_wall_n', kind: 'wall', x: 55.0, baseY: 0, z: 110.2, width: W, height: H, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });

            // 1. 中央 1 號主新聞演播廳（Grid [4~6, 4~6]）
            const studioWalls = [
                { id: 'sw_w1', x: 40.0, z: 45.0, w: 0.4, d: 8.0 },
                { id: 'sw_w2', x: 40.0, z: 65.0, w: 0.4, d: 8.0 },
                { id: 'sw_e1', x: 70.0, z: 45.0, w: 0.4, d: 8.0 },
                { id: 'sw_e2', x: 70.0, z: 65.0, w: 0.4, d: 8.0 },
                { id: 'sw_s1', x: 46.0, z: 40.0, w: 10.0, d: 0.4 },
                { id: 'sw_s2', x: 64.0, z: 40.0, w: 10.0, d: 0.4 },
                { id: 'sw_n1', x: 46.0, z: 70.0, w: 10.0, d: 0.4 },
                { id: 'sw_n2', x: 64.0, z: 70.0, w: 10.0, d: 0.4 }
            ];
            for (let i = 0; i < studioWalls.length; i++) {
                const sw = studioWalls[i];
                this._registerElement({ id: 'mbs_' + sw.id, kind: 'studio_wall', x: sw.x, baseY: 0, z: sw.z, width: sw.w, height: H, depth: sw.d, matKey: 'acoustic', material: M.acousticFoam, surfaceType: 'concrete' });
            }
            this._registerElement({ id: 'mbs_anchor_desk', kind: 'anchor_desk', x: 55.0, baseY: 0, z: 58.2, width: 6.4, height: 1.1, depth: 2.0, matKey: 'marble', material: M.marble, surfaceType: 'concrete' });
            this._registerElement({ id: 'mbs_news_backdrop', kind: 'backdrop', x: 55.0, baseY: 0, z: 62.2, width: 10.0, height: 3.4, depth: 0.4, matKey: 'gantry_blue', material: M.gantryBlue, surfaceType: 'wood' });
            const camSpots = [[45, 45], [65, 45], [45, 65], [65, 65]];
            for (let i = 0; i < 4; i++) {
                this._registerElement({ id: 'mbs_cam_crane_' + i, kind: 'camera_rig', x: camSpots[i][0], baseY: 0, z: camSpots[i][1], width: 1.6, height: 1.8, depth: 1.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
            }
            // [5,3] 離地 3.6 懸掛全玻璃窗「總導播控制室」（精準對齊 09 號模組 X: 49~61, Z: 31~39）
            this._registerElement({ id: 'mbs_director_floor', kind: 'director_room', x: 55.0, baseY: 3.3, z: 35.0, width: 12.0, height: 0.3, depth: 8.0, matKey: 'concrete_dark', material: M.concreteDark, surfaceType: 'concrete' });
            this._registerElement({ id: 'mbs_director_glass', kind: 'director_glass', x: 55.0, baseY: 4.5, z: 39.0, width: 11.6, height: 1.6, depth: 0.14, matKey: 'glass_bp', material: M.glassBulletproof, surfaceType: 'glass', blocksMovement: true, blocksBullets: false });

            // 2. 外圍四向環形公關走廊
            const pillarCoords = [[34, 34], [55, 34], [76, 34], [34, 55], [76, 55], [34, 76], [55, 76], [76, 76]];
            for (let i = 0; i < pillarCoords.length; i++) {
                this._registerElement({ id: 'mbs_marble_col_' + i, kind: 'marble_column', x: pillarCoords[i][0], baseY: 0, z: pillarCoords[i][1], width: 1.2, height: H, depth: 1.2, matKey: 'marble', material: M.marble, surfaceType: 'concrete' });
            }

            // 3. 西北與東北新聞編輯室區（12 組十字工作隔斷）
            const deskCenters = [
                [8, 10], [20, 10], [8, 22], [20, 22], [8, 34], [20, 34],
                [90, 10], [102, 10], [90, 22], [102, 22], [90, 34], [102, 34]
            ];
            for (let i = 0; i < deskCenters.length; i++) {
                const dx = deskCenters[i][0];
                const dz = deskCenters[i][1];
                this._registerElement({ id: 'mbs_cubicle_x_' + i, kind: 'cubicle', x: dx, baseY: 0, z: dz, width: 4.4, height: 1.3, depth: 0.3, matKey: 'plywood', material: M.plywood, surfaceType: 'wood' });
                this._registerElement({ id: 'mbs_cubicle_z_' + i, kind: 'cubicle', x: dx, baseY: 0, z: dz, width: 0.3, height: 1.3, depth: 4.4, matKey: 'plywood', material: M.plywood, surfaceType: 'wood' });
            }

            // 4. 西南化裝間與道具倉庫（Grid [0~2, 6~10]）
            this._registerElement({ id: 'mbs_makeup_div', kind: 'interior_wall', x: 15.0, baseY: 0, z: 80.0, width: 28.0, height: 3.6, depth: 0.4, matKey: 'dark_wall', material: M.darkWall });
            for (let z = 88.0; z <= 104.0; z += 8.0) {
                this._registerElement({ id: 'mbs_prop_crate_' + z, kind: 'prop_crate', x: 9.0, baseY: 0, z: z, width: 3.6, height: 1.6, depth: 2.2, matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood' });
            }

            // 5. 東南大樓電梯大廳與安保室（Grid [8~10, 6~10]）
            this._registerElement({ id: 'mbs_reception_desk', kind: 'reception', x: 92.0, baseY: 0, z: 75.0, width: 6.0, height: 1.1, depth: 1.4, matKey: 'marble', material: M.marble, surfaceType: 'concrete' });
            for (let i = 0; i < 4; i++) {
                batch.addBox('silver_steel', M.silverSteel, 109.6, 1.3, 72.0 + i * 4.5, 0.2, 2.6, 2.2);
            }

            // 6. 南北中央出入口大廳（Grid [3~7, 0~2] & [3~7, 8~10]）+ [3,2] & [7,2] 雙向樓梯
            this._registerElement({ id: 'mbs_conf_table_s', kind: 'conf_table', x: 55.0, baseY: 0, z: 18.0, width: 6.8, height: 0.85, depth: 2.0, matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood' });
            this._registerElement({ id: 'mbs_conf_table_n', kind: 'conf_table', x: 55.0, baseY: 0, z: 92.0, width: 6.8, height: 0.85, depth: 2.0, matKey: 'wood_crate', material: M.woodCrate, surfaceType: 'wood' });
            this._buildBoxStaircase('mbs_stair_w', 35.0, 0.0, 26.0, 2.4, 3.6, 6.0, 18, '+z', 'concrete', M.concrete, 'concrete');
            this._buildBoxStaircase('mbs_stair_e', 75.0, 0.0, 26.0, 2.4, 3.6, 6.0, 18, '+z', 'concrete', M.concrete, 'concrete');

            this.spawnPoints = [
                { x: 55.0, y: 0.0, z: 98.0, sector: 'studio_entrance_security' },
                { x: 35.0, y: 0.0, z: 95.0, sector: 'studio_entrance_security' },
                { x: 75.0, y: 0.0, z: 95.0, sector: 'studio_entrance_security' },
                { x: 15.0, y: 0.0, z: 25.0, sector: 'studio_newsroom_cubicles' },
                { x: 95.0, y: 0.0, z: 25.0, sector: 'studio_newsroom_cubicles' },
                { x: 15.0, y: 0.0, z: 85.0, sector: 'studio_makeup_prop_storage' },
                { x: 95.0, y: 0.0, z: 85.0, sector: 'studio_makeup_prop_storage' },
                { x: 55.0, y: 0.0, z: 54.0, sector: 'studio_main_news_stage' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // ====================================================================
        // 10G. 地圖四：【沙漠前線雷達哨站：孤狼陣地】（130 × 130，13 × 13 網格）
        // ====================================================================

        _buildOutpostLoneWolf() {
            const THREE = global.THREE;
            const M = this._createTacticalRangeMaterials();
            const batch = new InstanceBatchCollector(THREE, this._disposables);
            this._activeBatch = batch;
            this.spawnPoints = [];
            this._initGridRegistry(13, 13, 10.0, 'outpost_lone_wolf');

            const W = 130.0;
            const D = 130.0;

            this._registerElement({ id: 'olw_perim_w', kind: 'perim_wall', x: -0.2, baseY: 0, z: 65.0, width: 0.4, height: 3.6, depth: D, matKey: 'desert', material: M.desertWall });
            this._registerElement({ id: 'olw_perim_e', kind: 'perim_wall', x: 130.2, baseY: 0, z: 65.0, width: 0.4, height: 3.6, depth: D, matKey: 'desert', material: M.desertWall });
            this._registerElement({ id: 'olw_perim_s1', kind: 'perim_wall', x: 30.0, baseY: 0, z: -0.2, width: 60.0, height: 3.6, depth: 0.4, matKey: 'desert', material: M.desertWall });
            this._registerElement({ id: 'olw_perim_s2', kind: 'perim_wall', x: 100.0, baseY: 0, z: -0.2, width: 60.0, height: 3.6, depth: 0.4, matKey: 'desert', material: M.desertWall });
            this._registerElement({ id: 'olw_perim_n1', kind: 'perim_wall', x: 30.0, baseY: 0, z: 130.2, width: 60.0, height: 3.6, depth: 0.4, matKey: 'desert', material: M.desertWall });
            this._registerElement({ id: 'olw_perim_n2', kind: 'perim_wall', x: 100.0, baseY: 0, z: 130.2, width: 60.0, height: 3.6, depth: 0.4, matKey: 'desert', material: M.desertWall });

            // 1. 中央雙層雷達控制主樓（Grid [5~7, 5~7] -> 精準對齊 09 號模組 X: 50~80, Z: 50~80）
            const bldgWalls = [
                { id: 'f1_s1', x: 56.5, z: 50.2, w: 13.0, d: 0.4 },
                { id: 'f1_s2', x: 73.5, z: 50.2, w: 13.0, d: 0.4 },
                { id: 'f1_n1', x: 56.5, z: 79.8, w: 13.0, d: 0.4 },
                { id: 'f1_n2', x: 73.5, z: 79.8, w: 13.0, d: 0.4 },
                { id: 'f1_w1', x: 50.2, z: 56.5, w: 0.4, d: 13.0 },
                { id: 'f1_w2', x: 50.2, z: 73.5, w: 0.4, d: 13.0 },
                { id: 'f1_e1', x: 79.8, z: 56.5, w: 0.4, d: 13.0 },
                { id: 'f1_e2', x: 79.8, z: 73.5, w: 0.4, d: 13.0 }
            ];
            for (let i = 0; i < bldgWalls.length; i++) {
                const bw = bldgWalls[i];
                this._registerElement({ id: 'olw_' + bw.id, kind: 'radar_wall', x: bw.x, baseY: 0, z: bw.z, width: bw.w, height: 3.6, depth: bw.d, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
            }
            this._registerElement({ id: 'olw_radio_rack', kind: 'radio_rack', x: 61.0, baseY: 0, z: 65.0, width: 3.2, height: 2.4, depth: 2.0, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
            this._buildBoxStaircase('olw_stair_f1_f2', 54.5, 0.0, 65.0, 2.0, 3.6, 5.4, 18, '+z', 'silver_steel', M.silverSteel, 'steel');

            this._registerElement({ id: 'olw_floor2_slab', kind: 'floor_slab', x: 65.0, baseY: 3.4, z: 65.0, width: 30.0, height: 0.2, depth: 30.0, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
            this._registerElement({ id: 'olw_roof_slab', kind: 'roof_slab', x: 65.0, baseY: 7.0, z: 65.0, width: 30.0, height: 0.2, depth: 30.0, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
            this._buildBoxStaircase('olw_stair_f2_roof', 75.5, 3.6, 65.0, 2.0, 3.6, 5.4, 18, '-z', 'silver_steel', M.silverSteel, 'steel');
            this._registerElement({ id: 'olw_parapet_s', kind: 'parapet', x: 65.0, baseY: 7.2, z: 50.2, width: 30.0, height: 1.2, depth: 0.4, matKey: 'concrete', material: M.concrete });
            this._registerElement({ id: 'olw_parapet_n', kind: 'parapet', x: 65.0, baseY: 7.2, z: 79.8, width: 30.0, height: 1.2, depth: 0.4, matKey: 'concrete', material: M.concrete });
            this._registerElement({ id: 'olw_parapet_w', kind: 'parapet', x: 50.2, baseY: 7.2, z: 65.0, width: 0.4, height: 1.2, depth: 30.0, matKey: 'concrete', material: M.concrete });
            this._registerElement({ id: 'olw_parapet_e', kind: 'parapet', x: 79.8, baseY: 7.2, z: 65.0, width: 0.4, height: 1.2, depth: 30.0, matKey: 'concrete', material: M.concrete });
            batch.addCylinder('concrete_dark', M.concreteDark, 65.0, 8.6, 65.0, 4.2, 4.6, 2.8, 16);
            const radomeGeo = new THREE.SphereGeometry(5.0, 20, 14);
            this._disposables.push(radomeGeo);
            const radomeMesh = new THREE.Mesh(radomeGeo, M.radarWhite);
            radomeMesh.position.set(65.0, 11.0, 65.0);
            radomeMesh.castShadow = true;
            radomeMesh.receiveShadow = true;
            this.rootGroup.add(radomeMesh);
            this._registerElement({ id: 'olw_radome_col', kind: 'radome', x: 65.0, baseY: 7.2, z: 65.0, width: 9.2, height: 8.8, depth: 9.2, matKey: 'radar_white', material: M.radarWhite, surfaceType: 'steel', skipVisual: true });

            // 2. 四向開闊巡邏車道與 T 型防爆牆陣列
            const tWalls = [
                [42, 38, 6.0, 0.5], [65, 36, 6.0, 0.5], [88, 38, 6.0, 0.5],
                [42, 92, 6.0, 0.5], [65, 94, 6.0, 0.5], [88, 92, 6.0, 0.5],
                [38, 56, 0.5, 6.0], [38, 74, 0.5, 6.0], [92, 56, 0.5, 6.0], [92, 74, 0.5, 6.0]
            ];
            for (let i = 0; i < tWalls.length; i++) {
                this._registerElement({ id: 'olw_twall_' + i, kind: 't_wall', x: tWalls[i][0], baseY: 0, z: tWalls[i][1], width: tWalls[i][2], height: 2.4, depth: tWalls[i][3], matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });
            }
            this._registerElement({ id: 'olw_wrecked_jeep', kind: 'vehicle_cover', x: 46.0, baseY: 0, z: 44.0, width: 4.4, height: 1.75, depth: 2.2, rotY: 0.35, matKey: 'tent_olive', material: M.tentOlive, surfaceType: 'steel' });

            // 3. 西北裝甲車維修車間（Grid [0~2, 0~3]）
            batch.addBox('corrugated', M.corrugated, 15.0, 6.0, 18.0, 22.0, 0.25, 28.0);
            this._registerElement({ id: 'olw_apc_chassis', kind: 'apc_cover', x: 15.0, baseY: 0, z: 16.0, width: 3.4, height: 2.1, depth: 6.8, matKey: 'tent_olive', material: M.tentOlive, surfaceType: 'steel' });

            // 4. 東北野戰軍營與醫療帳篷區（Grid [10~12, 0~3]）
            for (let ti = 0; ti < 3; ti++) {
                const tz = 9.0 + ti * 11.0;
                this._registerElement({ id: 'olw_tent_' + ti, kind: 'military_tent', x: 115.0, baseY: 0, z: tz, width: 12.0, height: 3.2, depth: 8.0, matKey: 'tent_olive', material: M.tentOlive, surfaceType: 'wood', blocksMovement: false, blocksBullets: false });
                this._registerElement({ id: 'olw_tent_sandbag_' + ti, kind: 'sandbag_wall', x: 107.5, baseY: 0, z: tz, width: 0.8, height: 1.05, depth: 7.5, matKey: 'sandbag', material: M.sandbag, surfaceType: 'sand' });
            }

            // 5. 西南彈藥庫與發電機陣地（Grid [0~2, 9~12]）
            this._registerElement({ id: 'olw_gen_1', kind: 'generator', x: 10.0, baseY: 0, z: 104.0, width: 4.2, height: 2.2, depth: 2.4, matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel' });
            this._registerElement({ id: 'olw_gen_2', kind: 'generator', x: 10.0, baseY: 0, z: 114.0, width: 4.2, height: 2.2, depth: 2.4, matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel' });
            this._registerElement({ id: 'olw_ammo_berm', kind: 'blast_berm', x: 22.0, baseY: 0, z: 109.0, width: 0.8, height: 2.6, depth: 16.0, matKey: 'concrete', material: M.concrete, surfaceType: 'concrete' });

            // 6. 東南直升機起降坪（Grid [10~12, 9~12]）
            batch.addBox('helipad_pad', M.helipadPad, 114.0, 0.04, 114.0, 24.0, 0.08, 24.0);
            this._registerElement({ id: 'olw_fuel_tanker', kind: 'tanker_truck', x: 101.0, baseY: 0, z: 104.0, width: 2.8, height: 2.6, depth: 7.4, matKey: 'ammo_green', material: M.ammoGreen, surfaceType: 'steel' });

            // 7. 南北檢查站雙層鋼結構瞭望哨塔（[6,0] 與 [6,12]）
            const gateZs = [3.0, 127.0];
            for (let gi = 0; gi < gateZs.length; gi++) {
                const gz = gateZs[gi];
                this._registerElement({ id: 'olw_watchtower_' + gi, kind: 'watchtower', x: 56.0, baseY: 0, z: gz, width: 3.6, height: 4.2, depth: 3.6, matKey: 'matte_steel', material: M.matteSteel, surfaceType: 'steel' });
                this._registerElement({ id: 'olw_checkpoint_sandbag_' + gi, kind: 'sandbag_wall', x: 65.0, baseY: 0, z: gz + (gi === 0 ? 4.0 : -4.0), width: 6.0, height: 1.1, depth: 0.9, matKey: 'sandbag', material: M.sandbag, surfaceType: 'sand' });
            }

            this.spawnPoints = [
                { x: 65.0,  y: 0.0, z: 122.0, sector: 'outpost_perimeter_wall' },
                { x: 35.0,  y: 0.0, z: 118.0, sector: 'outpost_perimeter_wall' },
                { x: 95.0,  y: 0.0, z: 118.0, sector: 'outpost_perimeter_wall' },
                { x: 18.0,  y: 0.0, z: 22.0,  sector: 'outpost_vehicle_workshop' },
                { x: 112.0, y: 0.0, z: 22.0,  sector: 'outpost_medical_barracks' },
                { x: 18.0,  y: 0.0, z: 108.0, sector: 'outpost_ammo_generator' },
                { x: 112.0, y: 0.0, z: 108.0, sector: 'outpost_helipad' },
                { x: 65.0,  y: 3.6, z: 65.0,  sector: 'outpost_central_radar_hq' }
            ];

            batch.flushToGroup(this.rootGroup);
            this._activeBatch = null;
        }

        // 11. 物理碰撞註冊與資源清理
        // ====================================================================

        _registerColliders() {
            if (!this.physics || typeof this.physics.addBoxCollider !== 'function') return;

            for (let i = 0; i < this.buildings.length; i++) {
                const b = this.buildings[i];
                if (!b.blocksMovement && !b.blocksBullets) continue;
                const aabb = b.aabb;
                this.physics.addBoxCollider({
                    id: b.id,
                    minX: aabb.minX,
                    maxX: aabb.maxX,
                    minY: aabb.minY,
                    maxY: aabb.maxY,
                    minZ: aabb.minZ,
                    maxZ: aabb.maxZ,
                    surfaceType: b.surfaceType || 'concrete',
                    blocksMovement: b.blocksMovement,
                    blocksBullets: b.blocksBullets,
                    isDynamic: false,
                    ramp: b.ramp || null
                });
                this.registeredColliderIds.push(b.id);
            }
        }

        clear() {
            if (this.physics && typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];
            this.buildings = [];
            this.spawnPoints = [];
            this._blockRegistry = [];
            this._activeGridMeta = null;
            this.spatialGrid.clear();

            if (this.rootGroup && this.scene) {
                this.scene.remove(this.rootGroup);
            }
            this.rootGroup = null;

            for (let i = 0; i < this._disposables.length; i++) {
                const res = this._disposables[i];
                if (res && typeof res.dispose === 'function') {
                    res.dispose();
                }
            }
            this._disposables = [];
        }

        dispose() {
            this.clear();
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.scene = null;
            this.initialized = false;
        }
    }


    // ========================================================================
    // 12. 實例化與模組註冊匯出
    // ========================================================================

    const mapBuildingsInstance = new MapBuildings();

    const moduleExport = {
        MapBuildingsClass: MapBuildings,
        SpatialColliderGrid: SpatialColliderGrid,
        instance: mapBuildingsInstance,
        RANGE_DIMENSIONS: RANGE_DIMENSIONS,
        SHOOTING_LANES_X: SHOOTING_LANES_X,
        WARZONE_STREET_BUILDINGS: WARZONE_STREET_BUILDINGS,
        TACTICAL_MAP_SPECS: TACTICAL_MAP_SPECS,
        resolveTacticalMapSpec: resolveTacticalMapSpec
    };

    TacticalWarfare.MapBuildings = mapBuildingsInstance;
    TacticalWarfare.MapBuildings.TACTICAL_MAP_SPECS = TACTICAL_MAP_SPECS;
    TacticalWarfare.MapBuildings.resolveTacticalMapSpec = resolveTacticalMapSpec;
    TacticalWarfare.registerModule('10_map_buildings', moduleExport);
})(window);

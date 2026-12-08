(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('05_physics_collision.js requires 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const PHYSICS_CONFIG = Object.freeze({
        gravity: 22.0,
        terminalVelocity: -42.0,
        worldHalfExtent: 1000.0,
        defaultStepHeight: 0.34,
        playerRadius: 0.46,
        enemyRadius: 0.48,
        maxRayDistance: 1200.0,
        solverIterations: 4,
        spatialCellSize: 25.0
    });

    const _tmpOrigin = { x: 0, y: 0, z: 0 };
    const _tmpDir = { x: 0, y: 0, z: 0 };

    function clamp(val, min, max) {
        if (val < min) return min;
        if (val > max) return max;
        return val;
    }

    function normalizeVec3(v) {
        const len = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
        if (len < 1e-8) {
            v.x = 0;
            v.y = 0;
            v.z = -1;
            return 0;
        }
        const inv = 1 / len;
        v.x *= inv;
        v.y *= inv;
        v.z *= inv;
        return len;
    }

    function evalRampSurfaceY(box, x, z) {
        const ramp = box.ramp || (box.userData && box.userData.ramp);
        if (!ramp) return box.maxY;
        const coord = ramp.axis === 'x' ? x : z;
        const minC = typeof ramp.minCoord === 'number' ? ramp.minCoord : ramp.start;
        const maxC = typeof ramp.maxCoord === 'number' ? ramp.maxCoord : ramp.end;
        if (typeof minC !== 'number' || typeof maxC !== 'number') return box.maxY;
        const span = maxC - minC;
        const t = Math.abs(span) > 1e-6 ? clamp((coord - minC) / span, 0, 1) : 0;
        const sY = typeof ramp.startY === 'number' ? ramp.startY : box.minY;
        const eY = typeof ramp.endY === 'number' ? ramp.endY : box.maxY;
        return sY + (eY - sY) * t;
    }

    function intersectRayAABB(origin, dir, box) {
        let tMin = 0.0;
        let tMax = Infinity;

        if (Math.abs(dir.x) < 1e-8) {
            if (origin.x < box.minX || origin.x > box.maxX) return null;
        } else {
            const invX = 1.0 / dir.x;
            let t1 = (box.minX - origin.x) * invX;
            let t2 = (box.maxX - origin.x) * invX;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
            if (t1 > tMin) tMin = t1;
            if (t2 < tMax) tMax = t2;
            if (tMin > tMax) return null;
        }

        if (Math.abs(dir.y) < 1e-8) {
            if (origin.y < box.minY || origin.y > box.maxY) return null;
        } else {
            const invY = 1.0 / dir.y;
            let t1 = (box.minY - origin.y) * invY;
            let t2 = (box.maxY - origin.y) * invY;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
            if (t1 > tMin) tMin = t1;
            if (t2 < tMax) tMax = t2;
            if (tMin > tMax) return null;
        }

        if (Math.abs(dir.z) < 1e-8) {
            if (origin.z < box.minZ || origin.z > box.maxZ) return null;
        } else {
            const invZ = 1.0 / dir.z;
            let t1 = (box.minZ - origin.z) * invZ;
            let t2 = (box.maxZ - origin.z) * invZ;
            if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
            if (t1 > tMin) tMin = t1;
            if (t2 < tMax) tMax = t2;
            if (tMin > tMax) return null;
        }

        return tMin >= 0 ? tMin : null;
    }

    function intersectRaySphere(origin, dir, center, radius) {
        const ocX = origin.x - center.x;
        const ocY = origin.y - center.y;
        const ocZ = origin.z - center.z;

        const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
        const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
        const discriminant = b * b - c;

        if (discriminant < 0) return null;

        const sqrtDisc = Math.sqrt(discriminant);
        let t = -b - sqrtDisc;
        if (t < 0) {
            t = -b + sqrtDisc;
        }
        return t >= 0 ? t : null;
    }

    function computeBoxHitNormal(point, box) {
        const dxMin = Math.abs(point.x - box.minX);
        const dxMax = Math.abs(box.maxX - point.x);
        const dyMin = Math.abs(point.y - box.minY);
        const dyMax = Math.abs(box.maxY - point.y);
        const dzMin = Math.abs(point.z - box.minZ);
        const dzMax = Math.abs(box.maxZ - point.z);

        let minDist = dxMin;
        let normal = { x: -1, y: 0, z: 0 };

        if (dxMax < minDist) { minDist = dxMax; normal = { x: 1, y: 0, z: 0 }; }
        if (dyMin < minDist) { minDist = dyMin; normal = { x: 0, y: -1, z: 0 }; }
        if (dyMax < minDist) { minDist = dyMax; normal = { x: 0, y: 1, z: 0 }; }
        if (dzMin < minDist) { minDist = dzMin; normal = { x: 0, y: 0, z: -1 }; }
        if (dzMax < minDist) { minDist = dzMax; normal = { x: 0, y: 0, z: 1 }; }

        return normal;
    }

    function pushCircleOutOfBox(pos, vel, radius, box) {
        const closestX = clamp(pos.x, box.minX, box.maxX);
        const closestZ = clamp(pos.z, box.minZ, box.maxZ);
        const dx = pos.x - closestX;
        const dz = pos.z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq >= radius * radius) {
            return false;
        }

        const dist = Math.sqrt(distSq);
        if (dist > 1e-6) {
            const nx = dx / dist;
            const nz = dz / dist;
            const overlap = radius - dist + 0.002;
            pos.x += nx * overlap;
            pos.z += nz * overlap;

            if (vel) {
                const vn = vel.x * nx + vel.z * nz;
                if (vn < 0) {
                    vel.x -= vn * nx;
                    vel.z -= vn * nz;
                }
            }
            return true;
        }

        const penLeft = Math.abs(pos.x - box.minX);
        const penRight = Math.abs(box.maxX - pos.x);
        const penBack = Math.abs(pos.z - box.minZ);
        const penFront = Math.abs(box.maxZ - pos.z);
        const minPen = Math.min(penLeft, penRight, penBack, penFront);

        if (minPen === penLeft) {
            pos.x = box.minX - radius - 0.002;
            if (vel && vel.x > 0) vel.x = 0;
        } else if (minPen === penRight) {
            pos.x = box.maxX + radius + 0.002;
            if (vel && vel.x < 0) vel.x = 0;
        } else if (minPen === penBack) {
            pos.z = box.minZ - radius - 0.002;
            if (vel && vel.z > 0) vel.z = 0;
        } else {
            pos.z = box.maxZ + radius + 0.002;
            if (vel && vel.z < 0) vel.z = 0;
        }
        return true;
    }

    class SpatialColliderIndex {
        constructor(cellSize) {
            this.cellSize = cellSize || PHYSICS_CONFIG.spatialCellSize;
            this.invCellSize = 1.0 / this.cellSize;
            this.buckets = new Map();
            this._stamp = 1;
        }

        _encodeCell(cx, cz) {
            return (cx + 32768) * 65536 + (cz + 32768);
        }

        clear() {
            this.buckets.clear();
            this._stamp = 1;
        }

        insert(collider) {
            const c0 = Math.floor(collider.minX * this.invCellSize);
            const c1 = Math.floor(collider.maxX * this.invCellSize);
            const r0 = Math.floor(collider.minZ * this.invCellSize);
            const r1 = Math.floor(collider.maxZ * this.invCellSize);
            const keys = [];

            for (let cz = r0; cz <= r1; cz = cz + 1) {
                for (let cx = c0; cx <= c1; cx = cx + 1) {
                    const key = this._encodeCell(cx, cz);
                    let list = this.buckets.get(key);
                    if (!list) {
                        list = [];
                        this.buckets.set(key, list);
                    }
                    list.push(collider);
                    keys.push(key);
                }
            }
            collider._cellKeys = keys;
            collider._queryStamp = 0;
        }

        remove(collider) {
            const keys = collider._cellKeys;
            if (!Array.isArray(keys)) return;
            for (let i = 0; i < keys.length; i = i + 1) {
                const key = keys[i];
                const list = this.buckets.get(key);
                if (!list) continue;
                const idx = list.indexOf(collider);
                if (idx !== -1) {
                    list.splice(idx, 1);
                    if (list.length === 0) {
                        this.buckets.delete(key);
                    }
                }
            }
            collider._cellKeys = null;
        }

        queryAABB(minX, minZ, maxX, maxZ, outList) {
            const out = outList || [];
            out.length = 0;
            this._stamp = (this._stamp + 1) | 0;
            if (this._stamp === 0) this._stamp = 1;
            const stamp = this._stamp;

            const c0 = Math.floor(minX * this.invCellSize);
            const c1 = Math.floor(maxX * this.invCellSize);
            const r0 = Math.floor(minZ * this.invCellSize);
            const r1 = Math.floor(maxZ * this.invCellSize);

            for (let cz = r0; cz <= r1; cz = cz + 1) {
                for (let cx = c0; cx <= c1; cx = cx + 1) {
                    const list = this.buckets.get(this._encodeCell(cx, cz));
                    if (!list) continue;
                    for (let i = 0; i < list.length; i = i + 1) {
                        const item = list[i];
                        if (item._queryStamp === stamp) continue;
                        item._queryStamp = stamp;
                        if (item.maxX >= minX && item.minX <= maxX && item.maxZ >= minZ && item.minZ <= maxZ) {
                            out.push(item);
                        }
                    }
                }
            }
            return out;
        }

        querySegment(ox, oz, dx, dz, maxDist, outList) {
            const out = outList || [];
            out.length = 0;
            this._stamp = (this._stamp + 1) | 0;
            if (this._stamp === 0) this._stamp = 1;
            const stamp = this._stamp;

            const cs = this.cellSize;
            const invCs = this.invCellSize;

            let cx = Math.floor(ox * invCs);
            let cz = Math.floor(oz * invCs);
            const endX = ox + dx * maxDist;
            const endZ = oz + dz * maxDist;
            const endCx = Math.floor(endX * invCs);
            const endCz = Math.floor(endZ * invCs);

            const stepX = dx > 1e-8 ? 1 : (dx < -1e-8 ? -1 : 0);
            const stepZ = dz > 1e-8 ? 1 : (dz < -1e-8 ? -1 : 0);

            const tDeltaX = stepX !== 0 ? Math.abs(cs / dx) : Infinity;
            const tDeltaZ = stepZ !== 0 ? Math.abs(cs / dz) : Infinity;

            let tMaxX = Infinity;
            if (stepX > 0) {
                tMaxX = ((cx + 1) * cs - ox) / dx;
            } else if (stepX < 0) {
                tMaxX = (cx * cs - ox) / dx;
            }

            let tMaxZ = Infinity;
            if (stepZ > 0) {
                tMaxZ = ((cz + 1) * cs - oz) / dz;
            } else if (stepZ < 0) {
                tMaxZ = (cz * cs - oz) / dz;
            }

            const maxSteps = Math.abs(endCx - cx) + Math.abs(endCz - cz) + 4;
            for (let step = 0; step < maxSteps; step = step + 1) {
                const list = this.buckets.get(this._encodeCell(cx, cz));
                if (list) {
                    for (let i = 0; i < list.length; i = i + 1) {
                        const item = list[i];
                        if (item._queryStamp === stamp) continue;
                        item._queryStamp = stamp;
                        out.push(item);
                    }
                }

                if (cx === endCx && cz === endCz) break;

                if (tMaxX < tMaxZ) {
                    if (tMaxX > maxDist) break;
                    cx += stepX;
                    tMaxX += tDeltaX;
                } else {
                    if (tMaxZ > maxDist) break;
                    cz += stepZ;
                    tMaxZ += tDeltaZ;
                }
            }
            return out;
        }
    }

    class PhysicsCollisionEngine {
        constructor() {
            this.initialized = false;
            this.PHYSICS_CONFIG = PHYSICS_CONFIG;
            this.colliders = [];
            this._colliderMap = new Map();
            this._spatialIndex = new SpatialColliderIndex(PHYSICS_CONFIG.spatialCellSize);
            this._queryBuffer = [];
            this._rayBuffer = [];
            this._nextColliderId = 1;

            this._groundHeightProvider = null;
            this._enemyHitboxProvider = null;
            this._explosiveProvider = null;
            this._unsubscribers = [];
        }

        init(options) {
            const opts = options || {};
            if (typeof opts.getGroundHeight === 'function') {
                this._groundHeightProvider = opts.getGroundHeight;
            }
            if (typeof opts.getEnemyHitboxes === 'function') {
                this._enemyHitboxProvider = opts.getEnemyHitboxes;
            }
            if (typeof opts.getExplosives === 'function') {
                this._explosiveProvider = opts.getExplosives;
            }

            if (!this._groundHeightProvider) {
                this._groundHeightProvider = (x, z, currentY) => {
                    const tMod = TacticalWarfare.MapTerrainGround;
                    if (tMod) {
                        if (typeof tMod.getSurfaceHeightAt === 'function') {
                            return tMod.getSurfaceHeightAt(x, currentY, z);
                        }
                        if (typeof tMod.getHeightAt === 'function') {
                            return tMod.getHeightAt(x, z);
                        }
                    }
                    return 0;
                };
            }

            if (!this._enemyHitboxProvider) {
                this._enemyHitboxProvider = () => this._collectDefaultEnemyHitboxes();
            }
            if (!this._explosiveProvider) {
                this._explosiveProvider = () => this._collectDefaultExplosives();
            }

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }
            return this;
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this.clearDynamicColliders();
                    })
                );
            }
        }

        setProviders(providers) {
            if (!providers || typeof providers !== 'object') return;
            if (typeof providers.getGroundHeight === 'function') {
                this._groundHeightProvider = providers.getGroundHeight;
            }
            if (typeof providers.getEnemyHitboxes === 'function') {
                this._enemyHitboxProvider = providers.getEnemyHitboxes;
            }
            if (typeof providers.getExplosives === 'function') {
                this._explosiveProvider = providers.getExplosives;
            }
        }

        _collectDefaultEnemyHitboxes() {
            const out = [];
            const meshMgr = TacticalWarfare.EnemySoldierMesh;
            if (!meshMgr || typeof meshMgr.getAllSoldiers !== 'function') {
                return out;
            }

            const soldiers = meshMgr.getAllSoldiers();
            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || !s.alive) continue;

                const vol = typeof s.getHitVolumes === 'function' ? s.getHitVolumes() : null;
                const pos = vol && vol.position ? vol.position : s.position;
                if (!pos) continue;

                const head = vol && vol.head ? vol.head : { x: pos.x, y: pos.y + 1.56, z: pos.z, radius: 0.22 };
                const torso = vol && vol.torso ? vol.torso : { minY: pos.y + 0.1, maxY: pos.y + 1.42, radius: 0.48 };
                const r = Math.max(torso.radius || 0.48, 0.46);

                out.push({
                    zone: 'head',
                    active: true,
                    enemy: s,
                    center: { x: head.x, y: head.y, z: head.z },
                    radius: Math.max(head.radius || 0.17, 0.20)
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
        }

        _collectDefaultExplosives() {
            const out = [];
            const expMod = TacticalWarfare.MapExplosivesPickups || TacticalWarfare.MapPropsCovers;
            if (!expMod) return out;

            let list = null;
            if (typeof expMod.getBarrels === 'function') {
                list = expMod.getBarrels();
            } else if (typeof expMod.getExplosives === 'function') {
                list = expMod.getExplosives();
            } else if (Array.isArray(expMod.barrels)) {
                list = expMod.barrels;
            } else if (Array.isArray(expMod.explosives)) {
                list = expMod.explosives;
            } else if (expMod.barrels && typeof expMod.barrels.forEach === 'function') {
                list = [];
                expMod.barrels.forEach((b) => list.push(b));
            }

            if (!Array.isArray(list)) return out;

            for (let i = 0; i < list.length; i = i + 1) {
                const b = list[i];
                if (!b || b.exploded || b.destroyed) continue;
                const pos = b.position || (b.mesh && b.mesh.position);
                if (!pos) continue;

                out.push({
                    id: b.id,
                    exploded: false,
                    position: { x: pos.x, y: (pos.y || 0) + 0.55, z: pos.z },
                    hitRadius: b.hitRadius || b.radius || 0.65,
                    raw: b
                });
            }
            return out;
        }

        addBoxCollider(spec) {
            if (!spec) return null;

            let minX, maxX, minY, maxY, minZ, maxZ;
            if (typeof spec.minX === 'number' && typeof spec.maxX === 'number') {
                minX = spec.minX;
                maxX = spec.maxX;
                minY = typeof spec.minY === 'number' ? spec.minY : -1.0;
                maxY = typeof spec.maxY === 'number' ? spec.maxY : 4.0;
                minZ = spec.minZ;
                maxZ = spec.maxZ;
            } else {
                const cx = spec.x || 0;
                const cy = spec.y || 0;
                const cz = spec.z || 0;
                const halfW = (spec.width || 1) * 0.5;
                const halfH = (spec.height || 1) * 0.5;
                const halfD = (spec.depth || 1) * 0.5;
                minX = cx - halfW;
                maxX = cx + halfW;
                minY = cy - halfH;
                maxY = cy + halfH;
                minZ = cz - halfD;
                maxZ = cz + halfD;
            }

            const id = spec.id || ('col_' + (this._nextColliderId++));
            if (this._colliderMap.has(id)) {
                this.removeColliderById(id);
            }

            const ramp = spec.ramp || (spec.userData && spec.userData.ramp) || null;
            const collider = {
                id: id,
                minX: Math.min(minX, maxX),
                maxX: Math.max(minX, maxX),
                minY: Math.min(minY, maxY),
                maxY: Math.max(minY, maxY),
                minZ: Math.min(minZ, maxZ),
                maxZ: Math.max(minZ, maxZ),
                surfaceType: spec.surfaceType || 'concrete',
                blocksMovement: spec.blocksMovement !== false,
                blocksBullets: spec.blocksBullets !== false,
                isDynamic: Boolean(spec.isDynamic),
                ramp: ramp,
                userData: spec.userData || null,
                _cellKeys: null,
                _queryStamp: 0
            };

            this.colliders.push(collider);
            this._colliderMap.set(id, collider);
            this._spatialIndex.insert(collider);
            return collider;
        }

        addBoxColliders(list) {
            if (!Array.isArray(list)) return;
            for (let i = 0; i < list.length; i = i + 1) {
                this.addBoxCollider(list[i]);
            }
        }

        removeColliderById(id) {
            const existing = this._colliderMap.get(id);
            if (!existing) return false;
            this._colliderMap.delete(id);
            this._spatialIndex.remove(existing);
            const idx = this.colliders.indexOf(existing);
            if (idx !== -1) {
                this.colliders.splice(idx, 1);
            }
            return true;
        }

        clearDynamicColliders() {
            for (let i = this.colliders.length - 1; i >= 0; i = i - 1) {
                const col = this.colliders[i];
                if (col.isDynamic) {
                    this._colliderMap.delete(col.id);
                    this._spatialIndex.remove(col);
                    this.colliders.splice(i, 1);
                }
            }
        }

        clearAllColliders() {
            this.colliders.length = 0;
            this._colliderMap.clear();
            this._spatialIndex.clear();
        }

        getColliders() {
            return this.colliders;
        }

        getObstacles() {
            return this.colliders;
        }

        getBoxes() {
            return this.colliders;
        }

        queryCollidersNear(x, z, radius) {
            const r = typeof radius === 'number' && radius > 0 ? radius : 10.0;
            return this._spatialIndex.queryAABB(x - r, z - r, x + r, z + r, []).slice();
        }

        _getActivePlayBounds() {
            const tMod = TacticalWarfare.MapTerrainGround;
            if (tMod && typeof tMod.getPlayBounds === 'function') {
                const b = tMod.getPlayBounds();
                if (b && typeof b.minX === 'number' && typeof b.maxX === 'number') {
                    return b;
                }
            }
            const isRange = Boolean(
                GameState &&
                typeof GameState.get === 'function' &&
                (GameState.get('match.isFiringRange', false) || GameState.get('world.mapId', '') === 'firing_range')
            );
            if (isRange) {
                return { minX: -11.2, maxX: 11.2, minZ: -43.5, maxZ: 17.5 };
            }
            const h = PHYSICS_CONFIG.worldHalfExtent;
            return { minX: -h, maxX: h, minZ: -h, maxZ: h };
        }

        getGroundHeightAt(x, z, currentFeetY) {
            let groundY = 0;

            if (typeof this._groundHeightProvider === 'function') {
                const customY = this._groundHeightProvider(x, z, currentFeetY);
                if (typeof customY === 'number' && !Number.isNaN(customY)) {
                    groundY = customY;
                }
            }

            const feetY = typeof currentFeetY === 'number' ? currentFeetY : 0;
            const candidates = this._spatialIndex.queryAABB(x - 0.15, z - 0.15, x + 0.15, z + 0.15, this._queryBuffer);

            for (let i = 0; i < candidates.length; i = i + 1) {
                const box = candidates[i];
                if (!box.blocksMovement) continue;
                if (x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ) {
                    const topY = box.ramp ? evalRampSurfaceY(box, x, z) : box.maxY;
                    const maxClimb = box.ramp ? (PHYSICS_CONFIG.defaultStepHeight + 0.45) : PHYSICS_CONFIG.defaultStepHeight;
                    if (topY > groundY && topY <= feetY + maxClimb) {
                        groundY = topY;
                    }
                }
            }

            return groundY;
        }

        resolveEntityPairSeparation(posA, velA, radiusA, posB, velB, radiusB, shareRatio) {
            if (!posA || !posB) return false;
            const rSum = (radiusA || PHYSICS_CONFIG.enemyRadius) + (radiusB || PHYSICS_CONFIG.enemyRadius);
            const dx = posA.x - posB.x;
            const dz = posA.z - posB.z;
            const distSq = dx * dx + dz * dz;

            if (distSq >= rSum * rSum) return false;

            const dist = Math.sqrt(distSq);
            const nx = dist > 1e-6 ? dx / dist : 1;
            const nz = dist > 1e-6 ? dz / dist : 0;
            const overlap = rSum - dist;

            const ratioA = typeof shareRatio === 'number' ? clamp(shareRatio, 0, 1) : 0.5;
            const ratioB = 1 - ratioA;

            posA.x += nx * overlap * ratioA;
            posA.z += nz * overlap * ratioA;
            if (posB) {
                posB.x -= nx * overlap * ratioB;
                posB.z -= nz * overlap * ratioB;
            }

            if (velA) {
                const vnA = velA.x * nx + velA.z * nz;
                if (vnA < 0) {
                    velA.x -= vnA * nx * Math.max(0.5, ratioA);
                    velA.z -= vnA * nz * Math.max(0.5, ratioA);
                }
            }
            if (velB) {
                const vnB = velB.x * (-nx) + velB.z * (-nz);
                if (vnB < 0) {
                    velB.x -= vnB * (-nx) * Math.max(0.5, ratioB);
                    velB.z -= vnB * (-nz) * Math.max(0.5, ratioB);
                }
            }

            return true;
        }

        resolveCircleObstacles(pos, radius, vel, charHeight) {
            if (!pos) return false;
            const r = typeof radius === 'number' ? radius : PHYSICS_CONFIG.playerRadius;
            const h = typeof charHeight === 'number' ? charHeight : 1.75;
            const feetY = typeof pos.y === 'number' ? pos.y : 0;
            const headY = feetY + h;
            const stepHeight = PHYSICS_CONFIG.defaultStepHeight;

            const candidates = this._spatialIndex.queryAABB(
                pos.x - r - 0.5,
                pos.z - r - 0.5,
                pos.x + r + 0.5,
                pos.z + r + 0.5,
                this._queryBuffer
            );

            let hitAny = false;
            const iterations = PHYSICS_CONFIG.solverIterations;
            for (let iter = 0; iter < iterations; iter = iter + 1) {
                let iterHit = false;
                for (let i = 0; i < candidates.length; i = i + 1) {
                    const box = candidates[i];
                    if (!box.blocksMovement) continue;

                    if (box.ramp) {
                        const rampY = evalRampSurfaceY(box, pos.x, pos.z);
                        if (feetY >= Math.min(box.minY, rampY) - stepHeight - 0.18 && feetY <= box.maxY + 0.35) {
                            continue;
                        }
                    }

                    const boxHeight = box.maxY - box.minY;
                    const canStepOver = boxHeight <= stepHeight && feetY >= box.minY - 0.08 && feetY <= box.maxY;
                    if (canStepOver) continue;
                    if (headY <= box.minY + 0.04 || feetY >= box.maxY - 0.04) continue;

                    if (pushCircleOutOfBox(pos, vel, r, box)) {
                        hitAny = true;
                        iterHit = true;
                    }
                }
                if (!iterHit) break;
            }

            const bounds = this._getActivePlayBounds();
            if (pos.x < bounds.minX + r) { pos.x = bounds.minX + r; if (vel && vel.x < 0) vel.x = 0; hitAny = true; }
            if (pos.x > bounds.maxX - r) { pos.x = bounds.maxX - r; if (vel && vel.x > 0) vel.x = 0; hitAny = true; }
            if (pos.z < bounds.minZ + r) { pos.z = bounds.minZ + r; if (vel && vel.z < 0) vel.z = 0; hitAny = true; }
            if (pos.z > bounds.maxZ - r) { pos.z = bounds.maxZ - r; if (vel && vel.z > 0) vel.z = 0; hitAny = true; }

            return hitAny;
        }

        resolveWorldCollision(pos, radius, vel, charHeight) {
            return this.resolveCircleObstacles(pos, radius, vel, charHeight);
        }

        pushOutOfObstacles(pos, radius, vel) {
            return this.resolveCircleObstacles(pos, radius, vel, 1.75);
        }

        moveCharacter(entity, params) {
            if (!entity || !entity.position || !entity.velocity) {
                return { collidedWall: false, landed: false, groundY: 0 };
            }

            const opts = params || {};
            const dt = clamp(typeof opts.dt === 'number' ? opts.dt : 0.016, 0.0001, 0.08);
            const radius = typeof opts.radius === 'number' ? opts.radius : PHYSICS_CONFIG.playerRadius;
            const height = typeof opts.height === 'number' ? opts.height : 1.75;
            const stepHeight = typeof opts.stepHeight === 'number' ? opts.stepHeight : PHYSICS_CONFIG.defaultStepHeight;

            const pos = entity.position;
            const vel = entity.velocity;
            const wasGrounded = Boolean(entity.isGrounded);

            pos.x += vel.x * dt;
            pos.z += vel.z * dt;

            const bounds = this._getActivePlayBounds();
            const minXBound = bounds.minX + radius;
            const maxXBound = bounds.maxX - radius;
            const minZBound = bounds.minZ + radius;
            const maxZBound = bounds.maxZ - radius;

            let collidedWall = false;
            if (pos.x < minXBound) { pos.x = minXBound; if (vel.x < 0) vel.x = 0; collidedWall = true; }
            if (pos.x > maxXBound) { pos.x = maxXBound; if (vel.x > 0) vel.x = 0; collidedWall = true; }
            if (pos.z < minZBound) { pos.z = minZBound; if (vel.z < 0) vel.z = 0; collidedWall = true; }
            if (pos.z > maxZBound) { pos.z = maxZBound; if (vel.z > 0) vel.z = 0; collidedWall = true; }

            const feetY = pos.y;
            const headY = pos.y + height;
            const queryPad = radius + 0.5;
            const candidates = this._spatialIndex.queryAABB(
                pos.x - queryPad,
                pos.z - queryPad,
                pos.x + queryPad,
                pos.z + queryPad,
                this._queryBuffer
            );

            const iterations = opts.iterations || PHYSICS_CONFIG.solverIterations;
            for (let iter = 0; iter < iterations; iter = iter + 1) {
                let anyHit = false;
                for (let i = 0; i < candidates.length; i = i + 1) {
                    const box = candidates[i];
                    if (!box.blocksMovement) continue;

                    if (box.ramp) {
                        const rampY = evalRampSurfaceY(box, pos.x, pos.z);
                        if (feetY >= Math.min(box.minY, rampY) - stepHeight - 0.18 && feetY <= box.maxY + 0.35) {
                            continue;
                        }
                    }

                    const boxHeight = box.maxY - box.minY;
                    const canStepOver = boxHeight <= stepHeight && feetY >= box.minY - 0.08 && feetY <= box.maxY;
                    if (canStepOver) continue;
                    if (headY <= box.minY + 0.04 || feetY >= box.maxY - 0.04) continue;

                    if (pushCircleOutOfBox(pos, vel, radius, box)) {
                        collidedWall = true;
                        anyHit = true;
                    }
                }
                if (pos.x < minXBound) { pos.x = minXBound; if (vel.x < 0) vel.x = 0; }
                if (pos.x > maxXBound) { pos.x = maxXBound; if (vel.x > 0) vel.x = 0; }
                if (pos.z < minZBound) { pos.z = minZBound; if (vel.z < 0) vel.z = 0; }
                if (pos.z > maxZBound) { pos.z = maxZBound; if (vel.z > 0) vel.z = 0; }
                if (!anyHit) break;
            }

            vel.y = Math.max(PHYSICS_CONFIG.terminalVelocity, vel.y - PHYSICS_CONFIG.gravity * dt);
            pos.y += vel.y * dt;

            const groundY = this.getGroundHeightAt(pos.x, pos.z, pos.y - vel.y * dt);
            let landed = false;

            if (pos.y <= groundY) {
                if (!wasGrounded && vel.y < -2.5) {
                    landed = true;
                }
                pos.y = groundY;
                if (vel.y < 0) {
                    vel.y = 0;
                }
                entity.isGrounded = true;
            } else {
                entity.isGrounded = false;
            }

            return {
                collidedWall: collidedWall,
                landed: landed,
                groundY: groundY
            };
        }

        raycastCombat(origin, direction, options) {
            if (!origin || !direction) return null;

            const opts = options || {};
            const maxDist = typeof opts.maxDistance === 'number' ? opts.maxDistance : PHYSICS_CONFIG.maxRayDistance;
            const checkEnemies = opts.checkEnemies !== false;
            const checkExplosives = opts.checkExplosives !== false;
            const checkWorld = opts.checkWorld !== false;

            _tmpOrigin.x = origin.x;
            _tmpOrigin.y = origin.y;
            _tmpOrigin.z = origin.z;

            _tmpDir.x = direction.x;
            _tmpDir.y = direction.y;
            _tmpDir.z = direction.z;
            if (normalizeVec3(_tmpDir) === 0) return null;

            let bestHit = null;
            let bestDist = maxDist;

            if (checkWorld) {
                const candidates = this._spatialIndex.querySegment(
                    _tmpOrigin.x,
                    _tmpOrigin.z,
                    _tmpDir.x,
                    _tmpDir.z,
                    bestDist,
                    this._rayBuffer
                );
                for (let i = 0; i < candidates.length; i = i + 1) {
                    const box = candidates[i];
                    if (!box.blocksBullets) continue;
                    const t = intersectRayAABB(_tmpOrigin, _tmpDir, box);
                    if (t !== null && t < bestDist) {
                        bestDist = t;
                        const hitPt = {
                            x: _tmpOrigin.x + _tmpDir.x * t,
                            y: _tmpOrigin.y + _tmpDir.y * t,
                            z: _tmpOrigin.z + _tmpDir.z * t
                        };
                        bestHit = {
                            kind: 'world',
                            type: 'world',
                            distance: t,
                            point: hitPt,
                            normal: computeBoxHitNormal(hitPt, box),
                            surfaceType: box.surfaceType || 'concrete',
                            collider: box
                        };
                    }
                }
            }

            if (checkExplosives && typeof this._explosiveProvider === 'function') {
                const explosives = this._explosiveProvider();
                if (Array.isArray(explosives)) {
                    for (let i = 0; i < explosives.length; i = i + 1) {
                        const exp = explosives[i];
                        if (!exp || exp.exploded) continue;
                        let t = null;
                        if (exp.box) {
                            t = intersectRayAABB(_tmpOrigin, _tmpDir, exp.box);
                        } else if (exp.position) {
                            const r = exp.hitRadius || exp.radius || 0.65;
                            t = intersectRaySphere(_tmpOrigin, _tmpDir, exp.position, r);
                        }

                        if (t !== null && t < bestDist) {
                            bestDist = t;
                            const hitPt = {
                                x: _tmpOrigin.x + _tmpDir.x * t,
                                y: _tmpOrigin.y + _tmpDir.y * t,
                                z: _tmpOrigin.z + _tmpDir.z * t
                            };
                            bestHit = {
                                kind: 'explosive',
                                type: 'explosive',
                                distance: t,
                                point: hitPt,
                                normal: { x: -_tmpDir.x, y: -_tmpDir.y, z: -_tmpDir.z },
                                surfaceType: 'metal',
                                explosive: exp.raw || exp
                            };
                        }
                    }
                }
            }

            if (checkEnemies && typeof this._enemyHitboxProvider === 'function') {
                const hitboxes = this._enemyHitboxProvider();
                if (Array.isArray(hitboxes)) {
                    for (let i = 0; i < hitboxes.length; i = i + 1) {
                        const hb = hitboxes[i];
                        if (!hb || hb.active === false) continue;
                        let t = null;
                        if (hb.shape === 'box' && hb.box) {
                            t = intersectRayAABB(_tmpOrigin, _tmpDir, hb.box);
                        } else if (hb.center && typeof hb.radius === 'number') {
                            t = intersectRaySphere(_tmpOrigin, _tmpDir, hb.center, hb.radius);
                        }

                        if (t !== null && t < bestDist) {
                            bestDist = t;
                            const hitPt = {
                                x: _tmpOrigin.x + _tmpDir.x * t,
                                y: _tmpOrigin.y + _tmpDir.y * t,
                                z: _tmpOrigin.z + _tmpDir.z * t
                            };
                            bestHit = {
                                kind: 'enemy',
                                type: 'enemy',
                                distance: t,
                                point: hitPt,
                                normal: { x: -_tmpDir.x, y: -_tmpDir.y, z: -_tmpDir.z },
                                surfaceType: hb.zone === 'head' ? 'helmet' : 'flesh',
                                zone: hb.zone || 'torso',
                                isHeadshot: hb.zone === 'head',
                                enemy: hb.enemy || null,
                                hitbox: hb
                            };
                        }
                    }
                }
            }

            return bestHit;
        }

        hasLineOfSight(startPos, endPos) {
            if (!startPos || !endPos) return false;
            const dx = endPos.x - startPos.x;
            const dy = endPos.y - startPos.y;
            const dz = endPos.z - startPos.z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (dist < 1e-4) return true;

            const invDist = 1.0 / dist;
            const dir = { x: dx * invDist, y: dy * invDist, z: dz * invDist };
            const candidates = this._spatialIndex.querySegment(
                startPos.x,
                startPos.z,
                dir.x,
                dir.z,
                dist,
                this._rayBuffer
            );

            for (let i = 0; i < candidates.length; i = i + 1) {
                const box = candidates[i];
                if (!box.blocksBullets) continue;
                const t = intersectRayAABB(startPos, dir, box);
                if (t !== null && t > 0.05 && t < dist - 0.05) {
                    return false;
                }
            }
            return true;
        }

        computeExplosionFalloff(origin, targetPos, radius, checkOcclusion) {
            if (!origin || !targetPos || radius <= 0) return 0;
            const dx = targetPos.x - origin.x;
            const dy = targetPos.y - origin.y;
            const dz = targetPos.z - origin.z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (dist >= radius) return 0;

            const linearFactor = 1.0 - dist / radius;
            const curveFactor = 0.25 + 0.75 * linearFactor;
            if (checkOcclusion !== false) {
                const clear = this.hasLineOfSight(origin, targetPos);
                return clear ? curveFactor : curveFactor * 0.35;
            }
            return curveFactor;
        }

        emitExplosion(spec) {
            const data = spec || {};
            const payload = {
                position: data.position ? { x: data.position.x, y: data.position.y, z: data.position.z } : { x: 0, y: 0, z: 0 },
                radius: typeof data.radius === 'number' ? data.radius : 8.5,
                maxDamage: typeof data.maxDamage === 'number' ? data.maxDamage : 220,
                shakeRadius: typeof data.shakeRadius === 'number' ? data.shakeRadius : 30,
                source: data.source || 'explosive'
            };

            if (EventBus && Events.EXPLOSION_TRIGGERED) {
                EventBus.emit(Events.EXPLOSION_TRIGGERED, payload);
            }

            return payload;
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clearAllColliders();
            this.initialized = false;
        }
    }

    const physicsEngineInstance = new PhysicsCollisionEngine();

    const moduleExport = {
        PhysicsCollisionEngineClass: PhysicsCollisionEngine,
        SpatialColliderIndex: SpatialColliderIndex,
        instance: physicsEngineInstance,
        PHYSICS_CONFIG: PHYSICS_CONFIG,
        intersectRayAABB: intersectRayAABB,
        intersectRaySphere: intersectRaySphere
    };

    TacticalWarfare.PhysicsCollision = physicsEngineInstance;
    TacticalWarfare.registerModule('05_physics_collision', moduleExport);
})(window);

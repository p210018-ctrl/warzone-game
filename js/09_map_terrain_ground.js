/**
 * ============================================================================
 * 09_map_terrain_ground.js
 * 多地圖戰術地形、環氧樹脂靶場地坪、殘破街道柏油地面與高度場查詢系統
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

    const TERRAIN_CONFIG = Object.freeze({
        playHalfSize: 38.0,
        groundHalfSize: 120.0,
        gridSegments: 72,
        flatCoreRadius: 16.0,
        outerRiseStart: 20.0,
        maxOuterRise: 1.4,
        rangeHalfWidth: 11.2,
        rangeFrontZ: 17.5,
        rangeBackZ: -43.5
    });

    function clamp(val, minVal, maxVal) {
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function smoothstep(edge0, edge1, x) {
        const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
        return t * t * (3 - 2 * t);
    }

    function computeStreetGroundHeight(x, z) {
        // 街道中央路面保持平坦，兩側碎石與外圍有輕微殘破起伏
        const streetMask = 1 - smoothstep(6.5, 13.5, Math.abs(x));
        const radialDist = Math.sqrt(x * x + z * z);
        const outerBlend = smoothstep(TERRAIN_CONFIG.outerRiseStart, TERRAIN_CONFIG.playHalfSize + 14, radialDist);

        const wave = Math.sin(x * 0.14 + 0.5) * Math.cos(z * 0.11 - 0.3) * 0.55;
        const microRubble = Math.sin((x - z) * 0.28) * 0.18;
        return (wave * outerBlend + microRubble * (1 - streetMask * 0.85)) * TERRAIN_CONFIG.maxOuterRise;
    }

    function createEpoxyFloorTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        // 深色環氧樹脂底色
        ctx.fillStyle = '#171a1e';
        ctx.fillRect(0, 0, size, size);

        // 微弱雲紋與樹脂光澤變化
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

        // 細微刮痕與地面磨損線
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

        // 柏油顆粒與碎石
        for (let i = 0; i < 2400; i++) {
            const x = (i * 67) % size;
            const y = (i * 113) % size;
            ctx.fillStyle = i % 3 === 0 ? 'rgba(120,126,134,0.14)' : 'rgba(14,16,19,0.25)';
            ctx.fillRect(x, y, 2, 2);
        }

        // 路面裂縫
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

    class MapTerrainGround {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.textureFactory = null;
            this.currentMapId = 'warzone_ruined_street';

            this.rootGroup = null;
            this.groundMesh = null;
            this.groundGeometry = null;
            this.platformMeshes = [];
            this.perimeterMeshes = [];
            this.registeredColliderIds = [];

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
                if (stateMap && typeof stateMap === 'string') {
                    return stateMap;
                }
            }
            return 'warzone_ruined_street';
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('09_map_terrain_ground.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.textureFactory = opts.textureFactory || TacticalWarfare.PBRTextureFactory || null;
            this.currentMapId = this._resolveMapId(opts.mapId);

            if (!this.scene) {
                throw new Error('09_map_terrain_ground.js 找不到有效的 Three.js Scene');
            }

            this.clear();

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = this.currentMapId === 'firing_range'
                ? 'RangeEpoxyGroundGroup'
                : 'WarzoneStreetGroundGroup';
            this.scene.add(this.rootGroup);

            if (this.currentMapId === 'firing_range') {
                this._buildRangeEpoxyFloor();
            } else {
                this._buildStreetGround();
            }

            this._registerWithPhysics();

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        setMap(mapId) {
            const nextId = this._resolveMapId(mapId);
            if (!this.scene) return this;
            this.currentMapId = nextId;
            this.clear();

            const THREE = global.THREE;
            this.rootGroup = new THREE.Group();
            this.rootGroup.name = this.currentMapId === 'firing_range'
                ? 'RangeEpoxyGroundGroup'
                : 'WarzoneStreetGroundGroup';
            this.scene.add(this.rootGroup);

            if (this.currentMapId === 'firing_range') {
                this._buildRangeEpoxyFloor();
            } else {
                this._buildStreetGround();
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

        /**
         * 室內靶場：帶有細微刮痕與微弱反光的深色環氧樹脂地坪
         */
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

        /**
         * 殘破現代街道戰場：柏油路面、中央虛線與輕微碎石起伏
         */
        _buildStreetGround() {
            const THREE = global.THREE;
            const size = TERRAIN_CONFIG.groundHalfSize * 2;
            const segs = TERRAIN_CONFIG.gridSegments;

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

            // 街道中心斑駁分隔線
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
        }

        getHeightAt(x, z) {
            if (this.currentMapId === 'firing_range') {
                return 0;
            }
            return computeStreetGroundHeight(x, z);
        }

        getSurfaceTypeAt(x, z) {
            if (this.currentMapId === 'firing_range') {
                return 'concrete';
            }
            return Math.abs(x) <= 7.5 ? 'concrete' : 'dirt';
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
            return {
                minX: -24.0,
                maxX: 24.0,
                minZ: -32.0,
                maxZ: 22.0
            };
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
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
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
        TERRAIN_CONFIG: TERRAIN_CONFIG,
        computeStreetGroundHeight: computeStreetGroundHeight
    };

    TacticalWarfare.MapTerrainGround = mapTerrainGroundInstance;
    TacticalWarfare.registerModule('09_map_terrain_ground', moduleExport);
})(window);

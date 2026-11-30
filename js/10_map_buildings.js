/**
 * ============================================================================
 * 10_map_buildings.js
 * 多地圖建築系統：室內射擊靶場（firing_range）＋ 現代殘破街道戰場（warzone_ruined_street）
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

    const RANGE_DIMENSIONS = Object.freeze({
        halfWidth: 11.5,
        wallHeight: 6.2,
        frontZ: 14.0,
        backZ: -44.0
    });

    const SHOOTING_LANES_X = Object.freeze([-6.6, -2.2, 2.2, 6.6]);

    // 現代殘破街道戰場建築、斷壁殘垣與街頭掩體配置表
    const WARZONE_STREET_BUILDINGS = Object.freeze([
        // 街道西側殘破建築群（高低差與破口窗框／斷牆）
        {
            id: 'ruin_west_front_block',
            kind: 'ruined_building',
            x: -13.5,
            z: 14.0,
            width: 8.5,
            height: 6.8,
            depth: 10.5,
            rotationY: 0.04,
            color: 0x4c5157,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_west_mid_wall',
            kind: 'broken_wall',
            x: -11.2,
            z: 0.5,
            width: 2.2,
            height: 3.1,
            depth: 8.4,
            rotationY: -0.05,
            color: 0x565c63,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_west_north_tower',
            kind: 'ruined_building',
            x: -14.5,
            z: -16.5,
            width: 9.2,
            height: 8.2,
            depth: 11.0,
            rotationY: -0.03,
            color: 0x43484e,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },

        // 街道東側殘破建築群
        {
            id: 'ruin_east_front_block',
            kind: 'ruined_building',
            x: 13.5,
            z: 13.0,
            width: 8.5,
            height: 7.4,
            depth: 10.0,
            rotationY: -0.04,
            color: 0x484d53,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_east_mid_bunker',
            kind: 'ruined_building',
            x: 12.6,
            z: -1.5,
            width: 6.8,
            height: 4.3,
            depth: 7.8,
            rotationY: 0.06,
            color: 0x525860,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_east_north_block',
            kind: 'ruined_building',
            x: 14.2,
            z: -17.5,
            width: 9.0,
            height: 6.5,
            depth: 10.5,
            rotationY: 0.03,
            color: 0x454a50,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },

        // 街道中央與交叉口殘垣／防爆路障
        {
            id: 'street_barrier_south',
            kind: 'barricade',
            x: -2.6,
            z: 9.5,
            width: 4.2,
            height: 1.25,
            depth: 1.15,
            rotationY: 0.14,
            color: 0x5d636b,
            surfaceType: 'concrete',
            hasRebar: false,
            damagedTop: true
        },
        {
            id: 'street_barrier_center_east',
            kind: 'barricade',
            x: 4.4,
            z: -2.0,
            width: 4.6,
            height: 1.3,
            depth: 1.2,
            rotationY: -0.22,
            color: 0x585e66,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'street_barrier_center_west',
            kind: 'barricade',
            x: -4.8,
            z: -9.5,
            width: 4.4,
            height: 1.2,
            depth: 1.15,
            rotationY: 0.19,
            color: 0x5b6169,
            surfaceType: 'concrete',
            hasRebar: false,
            damagedTop: true
        },
        {
            id: 'ruin_north_checkpoint',
            kind: 'broken_wall',
            x: 0.0,
            z: -29.5,
            width: 14.5,
            height: 3.6,
            depth: 1.6,
            rotationY: 0,
            color: 0x4b5057,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        }
    ]);

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function computeRotatedAABB(centerX, baseY, centerZ, width, height, depth, rotY, rotX) {
        const cosY = Math.abs(Math.cos(rotY || 0));
        const sinY = Math.abs(Math.sin(rotY || 0));
        const cosX = Math.abs(Math.cos(rotX || 0));
        const sinX = Math.abs(Math.sin(rotX || 0));

        const effDepth = depth * cosX + height * sinX;
        const effHeight = depth * sinX + height * cosX;

        const halfW = width * 0.5;
        const halfD = effDepth * 0.5;

        const extentX = halfW * cosY + halfD * sinY;
        const extentZ = halfW * sinY + halfD * cosY;

        return {
            minX: centerX - extentX,
            maxX: centerX + extentX,
            minY: baseY - 0.08,
            maxY: baseY + effHeight,
            minZ: centerZ - extentZ,
            maxZ: centerZ + extentZ
        };
    }

    function createAcousticFoamTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const cells = 8;
        const step = size / cells;
        for (let gy = 0; gy < cells; gy++) {
            for (let gx = 0; gx < cells; gx++) {
                const x0 = gx * step;
                const y0 = gy * step;
                const grad = ctx.createRadialGradient(
                    x0 + step * 0.5,
                    y0 + step * 0.5,
                    step * 0.04,
                    x0 + step * 0.5,
                    y0 + step * 0.5,
                    step * 0.52
                );
                grad.addColorStop(0, '#5a6068');
                grad.addColorStop(0.55, '#35393f');
                grad.addColorStop(1, '#181a1d');
                ctx.fillStyle = grad;
                ctx.fillRect(x0, y0, step, step);
            }
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(14, 3);
        disposables.push(tex);
        return tex;
    }

    function createIndustrialWallTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#22262b';
        ctx.fillRect(0, 0, size, size);

        ctx.strokeStyle = '#14171a';
        ctx.lineWidth = 3;
        for (let i = 0; i <= 4; i++) {
            const p = (i / 4) * size;
            ctx.beginPath();
            ctx.moveTo(p, 0);
            ctx.lineTo(p, size);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(0, p);
            ctx.lineTo(size, p);
            ctx.stroke();
        }

        for (let i = 0; i < 650; i++) {
            const rx = ((i * 73) % 256);
            const ry = ((i * 137) % 256);
            ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.16)';
            ctx.fillRect(rx, ry, 2, 1);
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(8, 2);
        disposables.push(tex);
        return tex;
    }

    function createRuinedConcreteTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#5c6168';
        ctx.fillRect(0, 0, size, size);

        // 混凝土孔洞、焦痕與龜裂
        for (let i = 0; i < 950; i++) {
            const x = (i * 89) % size;
            const y = (i * 151) % size;
            const r = (i % 4) + 1;
            ctx.fillStyle = i % 3 === 0 ? 'rgba(22,24,27,0.28)' : 'rgba(130,136,144,0.12)';
            ctx.fillRect(x, y, r, r);
        }

        ctx.strokeStyle = 'rgba(25,27,30,0.55)';
        ctx.lineWidth = 2;
        for (let c = 0; c < 14; c++) {
            let cx = (c * 41 + 19) % size;
            let cy = (c * 67 + 11) % size;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            for (let s = 0; s < 5; s++) {
                cx += (((c + s) * 19) % 26) - 13;
                cy += (((c * 3 + s) * 17) % 24) - 8;
                ctx.lineTo(cx, cy);
            }
            ctx.stroke();
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(3, 3);
        disposables.push(tex);
        return tex;
    }

    class MapBuildings {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.terrain = null;
            this.textureFactory = null;
            this.currentMapId = 'warzone_ruined_street';

            this.rootGroup = null;
            this.buildings = [];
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
                throw new Error('10_map_buildings.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.terrain = opts.terrain || TacticalWarfare.MapTerrainGround || null;
            this.textureFactory = opts.textureFactory || TacticalWarfare.PBRTextureFactory || null;
            this.currentMapId = this._resolveMapId(opts.mapId);

            if (!this.scene) {
                throw new Error('10_map_buildings.js 找不到有效的 Three.js Scene');
            }

            this.clear();

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = this.currentMapId === 'firing_range'
                ? 'IndoorShootingRangeBuildings'
                : 'WarzoneRuinedStreetBuildings';
            this.scene.add(this.rootGroup);

            if (this.currentMapId === 'firing_range') {
                this._buildIndoorRangeStructure();
            } else {
                this._buildWarzoneRuinedStreet();
            }

            this._registerColliders();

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
                ? 'IndoorShootingRangeBuildings'
                : 'WarzoneRuinedStreetBuildings';
            this.scene.add(this.rootGroup);

            if (this.currentMapId === 'firing_range') {
                this._buildIndoorRangeStructure();
            } else {
                this._buildWarzoneRuinedStreet();
            }

            this._registerColliders();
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

        _getGroundHeight(x, z) {
            if (this.terrain && typeof this.terrain.getHeightAt === 'function') {
                return this.terrain.getHeightAt(x, z);
            }
            if (this.physics && typeof this.physics.getGroundHeightAt === 'function') {
                return this.physics.getGroundHeightAt(x, z, 0);
            }
            return 0;
        }

        _addStructuralBox(opts) {
            const THREE = global.THREE;
            const cfg = opts || {};
            const x = cfg.x || 0;
            const z = cfg.z || 0;
            const width = cfg.width || 1;
            const height = cfg.height || 1;
            const depth = cfg.depth || 1;
            const rotX = cfg.rotX || 0;
            const rotY = cfg.rotY || 0;
            const yOffset = cfg.yOffset || 0;
            const blocksMovement = cfg.blocksMovement !== undefined ? Boolean(cfg.blocksMovement) : true;
            const blocksBullets = cfg.blocksBullets !== undefined ? Boolean(cfg.blocksBullets) : true;

            const groundY = this._getGroundHeight(x, z);
            const baseY = groundY + yOffset;

            const geo = new THREE.BoxGeometry(width, height, depth);
            this._disposables.push(geo);

            const mesh = new THREE.Mesh(geo, cfg.material);
            mesh.name = cfg.id || 'RangePart';
            mesh.position.set(x, baseY + height * 0.5, z);
            mesh.rotation.set(rotX, rotY, 0);
            mesh.castShadow = cfg.castShadow !== undefined ? Boolean(cfg.castShadow) : true;
            mesh.receiveShadow = cfg.receiveShadow !== undefined ? Boolean(cfg.receiveShadow) : true;
            this.rootGroup.add(mesh);

            const aabb = computeRotatedAABB(x, baseY, z, width, height, depth, rotY, rotX);

            this.buildings.push({
                id: cfg.id || ('part_' + this.buildings.length),
                kind: cfg.kind || 'structure',
                position: { x: x, y: baseY, z: z },
                height: height,
                surfaceType: cfg.surfaceType || 'steel',
                blocksMovement: blocksMovement,
                blocksBullets: blocksBullets,
                aabb: aabb,
                group: mesh
            });

            return mesh;
        }

        /**
         * 建構真實現代戰場：殘破街道、破損建築群、裸露鋼筋與斷垣掩體
         */
        _buildWarzoneRuinedStreet() {
            const THREE = global.THREE;
            this.buildings = [];

            const ruinTex = createRuinedConcreteTexture(THREE, this._disposables);
            const wallTex = createIndustrialWallTexture(THREE, this._disposables);

            const concreteMat = new THREE.MeshStandardMaterial({
                color: 0x6b7179,
                map: ruinTex,
                roughness: 0.88,
                metalness: 0.08
            });

            const darkRubbleMat = new THREE.MeshStandardMaterial({
                color: 0x3f4348,
                map: wallTex,
                roughness: 0.92,
                metalness: 0.14
            });

            const rebarMat = new THREE.MeshStandardMaterial({
                color: 0x5a3828,
                roughness: 0.72,
                metalness: 0.75
            });

            const darkWindowMat = new THREE.MeshStandardMaterial({
                color: 0x121518,
                roughness: 0.35,
                metalness: 0.4
            });

            this._disposables.push(concreteMat, darkRubbleMat, rebarMat, darkWindowMat);

            const rebarGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.05, 6);
            const rubbleGeo = new THREE.DodecahedronGeometry(0.45, 0);
            const windowGeo = new THREE.BoxGeometry(1.35, 1.1, 0.25);
            this._disposables.push(rebarGeo, rubbleGeo, windowGeo);

            for (let i = 0; i < WARZONE_STREET_BUILDINGS.length; i++) {
                const def = WARZONE_STREET_BUILDINGS[i];
                const groundY = this._getGroundHeight(def.x, def.z);
                const baseY = groundY - 0.06;

                const group = new THREE.Group();
                group.name = def.id;
                group.position.set(def.x, baseY, def.z);
                group.rotation.y = def.rotationY || 0;

                // 主體結構（依殘破程度切出主牆與高低起伏斷垣）
                const bodyGeo = new THREE.BoxGeometry(def.width, def.height, def.depth);
                this._disposables.push(bodyGeo);
                const bodyMesh = new THREE.Mesh(bodyGeo, concreteMat);
                bodyMesh.position.set(0, def.height * 0.5, 0);
                bodyMesh.castShadow = true;
                bodyMesh.receiveShadow = true;
                group.add(bodyMesh);

                // 若為建築物，加入殘破窗框與頂部坍塌斷塊
                if (def.kind === 'ruined_building') {
                    const rows = Math.max(1, Math.floor((def.height - 1.5) / 2.4));
                    const cols = Math.max(1, Math.floor((def.depth - 2.0) / 3.0));
                    const facingSign = def.x < 0 ? 1 : -1;

                    for (let r = 0; r < rows; r++) {
                        for (let c = 0; c < cols; c++) {
                            if ((r + c) % 3 === 0) continue;
                            const winMesh = new THREE.Mesh(windowGeo, darkWindowMat);
                            winMesh.rotation.y = Math.PI * 0.5;
                            winMesh.position.set(
                                facingSign * (def.width * 0.5 + 0.04),
                                1.9 + r * 2.3,
                                -def.depth * 0.35 + c * 2.8
                            );
                            group.add(winMesh);
                        }
                    }
                }

                // 頂部殘破碎塊與裸露鋼筋
                if (def.damagedTop) {
                    const rubbleCount = def.kind === 'barricade' ? 3 : 6;
                    for (let k = 0; k < rubbleCount; k++) {
                        const rx = (((k * 37 + i * 13) % 100) / 100 - 0.5) * (def.width * 0.72);
                        const rz = (((k * 53 + i * 29) % 100) / 100 - 0.5) * (def.depth * 0.72);

                        const piece = new THREE.Mesh(rubbleGeo, darkRubbleMat);
                        const sc = 0.65 + ((k + i) % 4) * 0.25;
                        piece.scale.set(sc, sc * 0.75, sc);
                        piece.position.set(rx, def.height + 0.14, rz);
                        piece.rotation.set(k * 0.5, k * 0.9, k * 0.3);
                        piece.castShadow = true;
                        group.add(piece);
                    }
                }

                if (def.hasRebar) {
                    const barCount = def.kind === 'barricade' ? 2 : 5;
                    for (let b = 0; b < barCount; b++) {
                        const bx = (((b * 47 + i * 17) % 100) / 100 - 0.5) * (def.width * 0.65);
                        const bz = (((b * 61 + i * 23) % 100) / 100 - 0.5) * (def.depth * 0.65);
                        const bar = new THREE.Mesh(rebarGeo, rebarMat);
                        bar.position.set(bx, def.height + 0.35, bz);
                        bar.rotation.set(
                            (((b + i) % 3) - 1) * 0.22,
                            b * 0.7,
                            (((b * 2 + i) % 3) - 1) * 0.24
                        );
                        group.add(bar);
                    }
                }

                this.rootGroup.add(group);

                const aabb = computeRotatedAABB(
                    def.x,
                    baseY,
                    def.z,
                    def.width,
                    def.height,
                    def.depth,
                    def.rotationY || 0,
                    0
                );

                this.buildings.push({
                    id: def.id,
                    kind: def.kind,
                    position: { x: def.x, y: baseY, z: def.z },
                    height: def.height,
                    surfaceType: def.surfaceType || 'concrete',
                    blocksMovement: true,
                    blocksBullets: true,
                    aabb: aabb,
                    group: group
                });
            }
        }

        _buildIndoorRangeStructure() {
            const THREE = global.THREE;
            this.buildings = [];

            const foamTex = createAcousticFoamTexture(THREE, this._disposables);
            const wallTex = createIndustrialWallTexture(THREE, this._disposables);

            const outerWallMat = new THREE.MeshStandardMaterial({
                color: 0x22262c,
                map: wallTex,
                roughness: 0.68,
                metalness: 0.35
            });

            const acousticFoamMat = new THREE.MeshStandardMaterial({
                color: 0x3a3f46,
                map: foamTex,
                roughness: 0.92,
                metalness: 0.05
            });

            const pyramidTipMat = new THREE.MeshStandardMaterial({
                color: 0x4b5159,
                roughness: 0.88,
                metalness: 0.08
            });

            const armorSteelMat = new THREE.MeshStandardMaterial({
                color: 0x181b1f,
                roughness: 0.36,
                metalness: 0.88
            });

            const bulletGlassMat = new THREE.MeshPhysicalMaterial({
                color: 0x8fb5c2,
                transparent: true,
                opacity: 0.24,
                roughness: 0.08,
                metalness: 0.05,
                reflectivity: 0.9,
                depthWrite: false
            });

            const ductMat = new THREE.MeshStandardMaterial({
                color: 0x464d56,
                roughness: 0.44,
                metalness: 0.82
            });

            const baffleMat = new THREE.MeshStandardMaterial({
                color: 0x2b3037,
                roughness: 0.42,
                metalness: 0.84
            });

            const redBeaconMat = new THREE.MeshBasicMaterial({
                color: 0xff1e26
            });

            this._disposables.push(
                outerWallMat,
                acousticFoamMat,
                pyramidTipMat,
                armorSteelMat,
                bulletGlassMat,
                ductMat,
                baffleMat,
                redBeaconMat
            );

            const hw = RANGE_DIMENSIONS.halfWidth;
            const wh = RANGE_DIMENSIONS.wallHeight;
            const frontZ = RANGE_DIMENSIONS.frontZ;
            const backZ = RANGE_DIMENSIONS.backZ;
            const rangeLength = frontZ - backZ;
            const centerZ = (frontZ + backZ) * 0.5;

            this._addStructuralBox({
                id: 'range_wall_west',
                kind: 'wall',
                x: -hw,
                z: centerZ,
                width: 0.6,
                height: wh,
                depth: rangeLength + 1.2,
                material: outerWallMat,
                surfaceType: 'concrete'
            });

            this._addStructuralBox({
                id: 'range_wall_east',
                kind: 'wall',
                x: hw,
                z: centerZ,
                width: 0.6,
                height: wh,
                depth: rangeLength + 1.2,
                material: outerWallMat,
                surfaceType: 'concrete'
            });

            this._addStructuralBox({
                id: 'range_backstop_wall',
                kind: 'backstop',
                x: 0,
                z: backZ,
                width: hw * 2,
                height: wh,
                depth: 1.2,
                material: armorSteelMat,
                surfaceType: 'steel'
            });

            this._addStructuralBox({
                id: 'range_rear_wall',
                kind: 'wall',
                x: 0,
                z: frontZ + 4.5,
                width: hw * 2 + 1.2,
                height: wh,
                depth: 0.6,
                material: outerWallMat,
                surfaceType: 'concrete'
            });

            this._addStructuralBox({
                id: 'range_ceiling_slab',
                kind: 'ceiling',
                x: 0,
                z: centerZ,
                width: hw * 2 + 1.2,
                height: 0.5,
                depth: rangeLength + 6.0,
                yOffset: wh,
                material: outerWallMat,
                castShadow: false,
                blocksMovement: false
            });

            const foamSegCount = 12;
            const segDepth = (rangeLength - 4.0) / foamSegCount;
            const pyramidGeo = new THREE.ConeGeometry(0.36, 0.28, 4);
            pyramidGeo.rotateY(Math.PI * 0.25);
            this._disposables.push(pyramidGeo);

            for (let i = 0; i < foamSegCount; i++) {
                const zPos = backZ + 2.5 + (i + 0.5) * segDepth;

                this._addStructuralBox({
                    id: 'acoustic_panel_w_' + i,
                    kind: 'acoustic_wall',
                    x: -hw + 0.42,
                    z: zPos,
                    width: 0.24,
                    height: 3.6,
                    depth: segDepth - 0.06,
                    yOffset: 0.8,
                    material: acousticFoamMat,
                    surfaceType: 'foam',
                    blocksMovement: false
                });

                this._addStructuralBox({
                    id: 'acoustic_panel_e_' + i,
                    kind: 'acoustic_wall',
                    x: hw - 0.42,
                    z: zPos,
                    width: 0.24,
                    height: 3.6,
                    depth: segDepth - 0.06,
                    yOffset: 0.8,
                    material: acousticFoamMat,
                    surfaceType: 'foam',
                    blocksMovement: false
                });

                for (let py = 0; py < 4; py++) {
                    const yCone = 1.35 + py * 0.82;

                    const westCone = new THREE.Mesh(pyramidGeo, pyramidTipMat);
                    westCone.rotation.z = -Math.PI * 0.5;
                    westCone.position.set(-hw + 0.64, yCone, zPos);
                    this.rootGroup.add(westCone);

                    const eastCone = new THREE.Mesh(pyramidGeo, pyramidTipMat);
                    eastCone.rotation.z = Math.PI * 0.5;
                    eastCone.position.set(hw - 0.64, yCone, zPos);
                    this.rootGroup.add(eastCone);
                }
            }

            const dividerX = [-8.8, -4.4, 0.0, 4.4, 8.8];
            for (let i = 0; i < dividerX.length; i++) {
                const dx = dividerX[i];

                this._addStructuralBox({
                    id: 'booth_armor_lower_' + i,
                    kind: 'booth_divider',
                    x: dx,
                    z: 8.4,
                    width: 0.16,
                    height: 1.25,
                    depth: 2.3,
                    material: armorSteelMat,
                    surfaceType: 'steel'
                });

                this._addStructuralBox({
                    id: 'booth_armor_post_' + i,
                    kind: 'booth_divider',
                    x: dx,
                    z: 7.35,
                    width: 0.18,
                    height: 2.45,
                    depth: 0.22,
                    material: armorSteelMat,
                    surfaceType: 'steel'
                });

                this._addStructuralBox({
                    id: 'booth_glass_upper_' + i,
                    kind: 'booth_glass',
                    x: dx,
                    z: 8.4,
                    width: 0.05,
                    height: 1.15,
                    depth: 2.1,
                    yOffset: 1.25,
                    material: bulletGlassMat,
                    surfaceType: 'glass',
                    castShadow: false,
                    blocksBullets: false
                });
            }

            const ductX = [-5.5, 5.5];
            for (let d = 0; d < ductX.length; d++) {
                this._addStructuralBox({
                    id: 'ceiling_vent_duct_' + d,
                    kind: 'vent_duct',
                    x: ductX[d],
                    z: centerZ,
                    width: 1.15,
                    height: 0.68,
                    depth: rangeLength - 2.0,
                    yOffset: wh - 0.72,
                    material: ductMat,
                    surfaceType: 'metal',
                    blocksMovement: false,
                    blocksBullets: false
                });
            }

            const baffleZList = [-36.0, -25.0, -14.0, -3.0];
            for (let b = 0; b < baffleZList.length; b++) {
                this._addStructuralBox({
                    id: 'ceiling_ricochet_baffle_' + b,
                    kind: 'baffle',
                    x: 0,
                    z: baffleZList[b],
                    width: hw * 2 - 1.2,
                    height: 0.14,
                    depth: 1.35,
                    yOffset: wh - 1.25,
                    rotX: -0.34,
                    material: baffleMat,
                    surfaceType: 'steel',
                    blocksMovement: false
                });
            }

            const beaconPositions = [
                { x: -8.5, y: 4.8, z: backZ + 0.68 },
                { x: 0.0, y: 5.1, z: backZ + 0.68 },
                { x: 8.5, y: 4.8, z: backZ + 0.68 }
            ];
            const beaconGeo = new THREE.BoxGeometry(0.28, 0.12, 0.08);
            this._disposables.push(beaconGeo);

            for (let r = 0; r < beaconPositions.length; r++) {
                const bp = beaconPositions[r];
                const beaconMesh = new THREE.Mesh(beaconGeo, redBeaconMat);
                beaconMesh.name = 'RangeRedSafetyBeacon_' + r;
                beaconMesh.position.set(bp.x, bp.y, bp.z);
                this.rootGroup.add(beaconMesh);
            }
        }

        _registerColliders() {
            if (!this.physics || typeof this.physics.addBoxCollider !== 'function') {
                return;
            }

            if (typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];

            for (let i = 0; i < this.buildings.length; i++) {
                const b = this.buildings[i];
                if (!b.blocksMovement && !b.blocksBullets) continue;

                const colId = 'bldg_' + b.id;
                this.physics.addBoxCollider({
                    id: colId,
                    minX: b.aabb.minX,
                    maxX: b.aabb.maxX,
                    minY: b.aabb.minY,
                    maxY: b.aabb.maxY,
                    minZ: b.aabb.minZ,
                    maxZ: b.aabb.maxZ,
                    surfaceType: b.surfaceType,
                    blocksMovement: b.blocksMovement,
                    blocksBullets: b.blocksBullets,
                    isDynamic: false,
                    userData: { buildingId: b.id, kind: b.kind }
                });
                this.registeredColliderIds.push(colId);
            }
        }

        getBuildings() {
            return this.buildings;
        }

        getShootingLanes() {
            return SHOOTING_LANES_X.map((lx, idx) => ({
                laneIndex: idx,
                x: lx,
                z: 8.2,
                y: this._getGroundHeight(lx, 8.2)
            }));
        }

        getEnemySpawnCandidates() {
            if (this.currentMapId === 'firing_range') {
                const lanes = this.getShootingLanes();
                return lanes.map((l) => ({
                    x: clamp(l.x, -9.5, 9.5),
                    y: this._getGroundHeight(l.x, -22.0),
                    z: -22.0
                }));
            }

            const rawSpawns = [
                { x: -6.2, z: -24.0 },
                { x: 0.0, z: -26.0 },
                { x: 6.2, z: -24.0 },
                { x: -7.5, z: -12.0 },
                { x: 7.5, z: -12.0 },
                { x: -5.5, z: 4.0 },
                { x: 5.5, z: 4.0 },
                { x: 0.0, z: -18.0 }
            ];

            return rawSpawns.map((pt) => ({
                x: pt.x,
                y: this._getGroundHeight(pt.x, pt.z),
                z: pt.z
            }));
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
            this.buildings = [];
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

    const mapBuildingsInstance = new MapBuildings();

    const moduleExport = {
        MapBuildingsClass: MapBuildings,
        instance: mapBuildingsInstance,
        WARZONE_STREET_BUILDINGS: WARZONE_STREET_BUILDINGS,
        RANGE_DIMENSIONS: RANGE_DIMENSIONS,
        SHOOTING_LANES_X: SHOOTING_LANES_X
    };

    TacticalWarfare.MapBuildings = mapBuildingsInstance;
    TacticalWarfare.registerModule('10_map_buildings', moduleExport);
})(window);

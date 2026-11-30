/**
 * ============================================================================
 * 11_map_props_covers.js
 * 多地圖道具與目標系統：室內靶場靶道／射擊台 ＋ 殘破街道掩體／油桶／補給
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

    const LANE_X_LIST = Object.freeze([-6.6, -2.2, 2.2, 6.6]);
    const TARGET_Z_LIST = Object.freeze([-12.0, -22.0, -34.0]);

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
        ctx.roundRect(w * 0.5 - 52, 132, 104, 155, 16);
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

    class MapPropsCovers {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.terrain = null;
            this.textureFactory = null;
            this.currentMapId = 'warzone_ruined_street';

            this.rootGroup = null;
            this.props = [];
            this.barrels = [];
            this.pickups = [];
            this.registeredStaticColliderIds = [];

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
                if (stateMap && typeof stateMap === 'string') {
                    return stateMap;
                }
            }
            return 'warzone_ruined_street';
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
            this.textureFactory = opts.textureFactory || TacticalWarfare.PBRTextureFactory || null;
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

        _rebuildForCurrentMap() {
            const THREE = global.THREE;
            this.clear();

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = this.currentMapId === 'firing_range'
                ? 'IndoorShootingRangeProps'
                : 'WarzoneRuinedStreetProps';
            this.scene.add(this.rootGroup);

            if (this.currentMapId === 'firing_range') {
                this._buildShootingBenchesAndRails();
                this._registerStaticColliders();
                this.spawnBarrels();
                this.spawnInitialPickups();
            } else {
                this._buildStreetCratesAndBarriers();
                this._registerStaticColliders();
                this.spawnBarrels();
                this.spawnInitialPickups();
            }
        }

        setMap(mapId) {
            const nextId = this._resolveMapId(mapId);
            if (!this.scene) return this;
            this.currentMapId = nextId;
            this._rebuildForCurrentMap();
            return this;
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
                                ttl: 35
                            });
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

        /**
         * 殘破現代街道：木箱與低矮街頭路障掩體
         */
        _buildStreetCratesAndBarriers() {
            const THREE = global.THREE;
            this.props = [];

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
                const groundY = this._getGroundHeight(def.x, def.z);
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

                const cos = Math.abs(Math.cos(def.rotY || 0));
                const sin = Math.abs(Math.sin(def.rotY || 0));
                const extX = (def.w * 0.5) * cos + (def.d * 0.5) * sin;
                const extZ = (def.w * 0.5) * sin + (def.d * 0.5) * cos;

                this.props.push({
                    id: def.id,
                    kind: def.kind,
                    surfaceType: def.surfaceType,
                    blocksBullets: true,
                    aabb: {
                        minX: def.x - extX,
                        maxX: def.x + extX,
                        minY: baseY - 0.1,
                        maxY: baseY + def.h,
                        minZ: def.z - extZ,
                        maxZ: def.z + extZ
                    },
                    mesh: mesh
                });
            }
        }

        /**
         * 室內靶場：金屬射擊台、防滑橡膠墊與天花板電動軌道
         */
        _buildShootingBenchesAndRails() {
            const THREE = global.THREE;
            this.props = [];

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
                const groundY = this._getGroundHeight(lx, 7.6);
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

                this.props.push({
                    id: 'shooting_bench_' + i,
                    kind: 'bench',
                    surfaceType: 'metal',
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
                });
            }
        }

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
            } else {
                this._spawnStreetExplosiveBarrels(THREE);
            }

            this._updateWorldCounters();
        }

        _spawnStreetExplosiveBarrels(THREE) {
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

            const cylGeo = new THREE.CylinderGeometry(BARREL_RADIUS, BARREL_RADIUS, BARREL_HEIGHT, 18);
            const rimGeo = new THREE.TorusGeometry(BARREL_RADIUS * 0.98, 0.035, 8, 20);
            rimGeo.rotateX(Math.PI * 0.5);
            this._disposables.push(cylGeo, rimGeo);

            for (let i = 0; i < STREET_BARREL_DEFS.length; i++) {
                const def = STREET_BARREL_DEFS[i];
                const groundY = this._getGroundHeight(def.x, def.z);
                const baseY = groundY - 0.03;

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
                    const groundY = this._getGroundHeight(lx, tz);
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

        spawnInitialPickups() {
            this.clearPickups();
            if (this.currentMapId === 'firing_range') return;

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
        }

        spawnPickup(x, z, opts) {
            const THREE = global.THREE;
            if (!THREE || !this.rootGroup) return null;

            const spec = opts || {};
            const groundY = this._getGroundHeight(x, z);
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
                    const dz = playerPosition.z - p.position.z;
                    if (dx * dx + dz * dz <= PICKUP_COLLECT_RADIUS * PICKUP_COLLECT_RADIUS) {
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

    const mapPropsCoversInstance = new MapPropsCovers();

    const moduleExport = {
        MapPropsCoversClass: MapPropsCovers,
        instance: mapPropsCoversInstance,
        LANE_X_LIST: LANE_X_LIST,
        TARGET_Z_LIST: TARGET_Z_LIST,
        STREET_CRATE_DEFS: STREET_CRATE_DEFS,
        STREET_BARREL_DEFS: STREET_BARREL_DEFS
    };

    TacticalWarfare.MapPropsCovers = mapPropsCoversInstance;
    TacticalWarfare.registerModule('11_map_props_covers', moduleExport);
})(window);

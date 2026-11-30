/**
 * ============================================================================
 * 11_map_props_covers.js
 * 室內靶場金屬射擊台、防滑橡膠墊、電動軌道、人形靶紙與鋼製目標靶系統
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

        // 防滑凸點與磨損刮痕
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

        // 牛皮／戰術靶紙底色
        ctx.fillStyle = '#b9a37e';
        ctx.fillRect(0, 0, w, h);

        // 靶紙邊框與刻度
        ctx.strokeStyle = '#383228';
        ctx.lineWidth = 4;
        ctx.strokeRect(10, 10, w - 20, h - 20);

        // 人形剪影輪廓
        ctx.fillStyle = 'rgba(42, 38, 32, 0.78)';
        ctx.beginPath();
        ctx.arc(w * 0.5, 92, 32, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.roundRect(w * 0.5 - 52, 132, 104, 155, 16);
        ctx.fill();

        ctx.fillRect(w * 0.5 - 46, 287, 38, 175);
        ctx.fillRect(w * 0.5 + 8, 287, 38, 175);

        // 胸部與頭部命中區環線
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

            this.rootGroup = null;
            this.props = [];
            this.barrels = [];
            this.pickups = [];
            this.registeredStaticColliderIds = [];

            this._disposables = [];
            this._unsubscribers = [];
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

            if (!this.scene) {
                throw new Error('11_map_props_covers.js 找不到有效的 Three.js Scene');
            }

            this.clear();

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'IndoorShootingRangeProps';
            this.scene.add(this.rootGroup);

            this._buildShootingBenchesAndRails();
            this._registerStaticColliders();
            this.spawnBarrels();
            this.spawnInitialPickups();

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

        _bindEvents() {
            if (!EventBus || !Events) return;

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this._registerStaticColliders();
                        this.spawnBarrels();
                        this.spawnInitialPickups();
                    })
                );
            }

            if (Events.EXPLOSION_TRIGGERED) {
                this._unsubscribers.push(
                    EventBus.on(Events.EXPLOSION_TRIGGERED, (payload) => {
                        if (!payload || !payload.position) return;
                        this._applyExplosionToBarrels(
                            payload.position,
                            payload.radius || 6.0,
                            payload.maxDamage || 120,
                            payload.source
                        );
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

                // 前景金屬射擊台（低於射擊線，不擋玩家視線與射線）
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

                // 磨損防滑橡膠墊
                const matGeo = new THREE.BoxGeometry(benchW - 0.14, 0.03, benchD - 0.12);
                this._disposables.push(matGeo);
                const matMesh = new THREE.Mesh(matGeo, rubberMat);
                matMesh.name = 'rubber_mat_' + i;
                matMesh.position.set(lx, baseY + benchH + 0.015, benchZ);
                matMesh.receiveShadow = true;
                this.rootGroup.add(matMesh);

                // 射擊位地面防滑橡膠墊
                const floorMatGeo = new THREE.BoxGeometry(2.1, 0.02, 2.4);
                this._disposables.push(floorMatGeo);
                const floorMatMesh = new THREE.Mesh(floorMatGeo, rubberMat);
                floorMatMesh.name = 'lane_floor_mat_' + i;
                floorMatMesh.position.set(lx, baseY + 0.01, 9.4);
                floorMatMesh.receiveShadow = true;
                this.rootGroup.add(floorMatMesh);

                // 天花板電動軌道
                const railMesh = new THREE.Mesh(railGeo, railSteelMat);
                railMesh.name = 'overhead_rail_' + i;
                railMesh.position.set(lx, 4.75, -15.0);
                this.rootGroup.add(railMesh);

                // 靶道懸掛滑車支架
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
                    blocksBullets: false,
                    isDynamic: false
                });
                this.registeredStaticColliderIds.push(colId);
            }
        }

        /**
         * 生成靶道懸掛的人形戰術靶紙與黑色鋼製目標靶（可射擊測試、不還擊）
         */
        spawnBarrels() {
            const THREE = global.THREE;
            if (!THREE || !this.rootGroup) return;

            for (let i = 0; i < this.barrels.length; i++) {
                const b = this.barrels[i];
                if (b.group && b.group.parent) {
                    b.group.parent.remove(b.group);
                }
                if (this.physics && typeof this.physics.removeColliderById === 'function') {
                    this.physics.removeColliderById(b.colliderId);
                }
            }
            this.barrels = [];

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
                    const box = {
                        minX: lx - hitR,
                        maxX: lx + hitR,
                        minY: centerY - hitR,
                        maxY: centerY + hitR,
                        minZ: tz - 0.25,
                        maxZ: tz + 0.25
                    };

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
                        box: box,
                        colliderId: '',
                        group: group
                    });
                }
            }

            this._updateWorldCounters();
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

            // 靶場目標受擊後晃動回饋，不摧毀、不引爆
            if (barrel.group) {
                const tiltDir = (damageAmount || 10) > 0 ? 1 : -1;
                barrel.group.rotation.x = tiltDir * 0.24;
                barrel.group.rotation.z = (Math.random() - 0.5) * 0.12;
            }
            return false;
        }

        detonateBarrel() {
            // 室內靶場不引爆高爆桶
        }

        _applyExplosionToBarrels() {
            // 室內靶場不連鎖引爆
        }

        spawnInitialPickups() {
            this.clearPickups();
        }

        spawnPickup() {
            return null;
        }

        update(deltaTime) {
            const dt = Math.min(0.1, Math.max(0.0001, deltaTime || 0.016));
            // 讓受擊晃動的靶紙與鋼靶平順回正
            for (let i = 0; i < this.barrels.length; i++) {
                const grp = this.barrels[i] && this.barrels[i].group;
                if (!grp) continue;
                const decay = Math.exp(-9.0 * dt);
                grp.rotation.x *= decay;
                grp.rotation.z *= decay;
            }
        }

        _updateWorldCounters() {
            if (!GameState || !GameState.raw || !GameState.raw.world) {
                return;
            }
            GameState.raw.world.activeBarrels = this.barrels.length;
            GameState.raw.world.activePickups = 0;
        }

        clearPickups() {
            this.pickups = [];
            this._updateWorldCounters();
        }

        clear() {
            this.clearPickups();
            this.barrels = [];

            if (this.physics && typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredStaticColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredStaticColliderIds[i]);
                }
            }
            this.registeredStaticColliderIds = [];

            if (this.rootGroup && this.scene) {
                this.scene.remove(this.rootGroup);
            }
            this.rootGroup = null;
            this.props = [];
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

    const mapPropsCoversInstance = new MapPropsCovers();

    const moduleExport = {
        MapPropsCoversClass: MapPropsCovers,
        instance: mapPropsCoversInstance,
        LANE_X_LIST: LANE_X_LIST,
        TARGET_Z_LIST: TARGET_Z_LIST
    };

    TacticalWarfare.MapPropsCovers = mapPropsCoversInstance;
    TacticalWarfare.registerModule('11_map_props_covers', moduleExport);
})(window);

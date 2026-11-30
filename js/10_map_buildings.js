/**
 * ============================================================================
 * 10_map_buildings.js
 * 現代軍事戰術室內射擊靶場建築、吸音牆面、防彈隔間與通風擋板系統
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

    const RANGE_DIMENSIONS = Object.freeze({
        halfWidth: 11.5,
        wallHeight: 6.2,
        frontZ: 14.0,
        backZ: -44.0
    });

    const SHOOTING_LANES_X = Object.freeze([-6.6, -2.2, 2.2, 6.6]);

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
            minY: baseY - 0.05,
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

    class MapBuildings {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.terrain = null;
            this.textureFactory = null;

            this.rootGroup = null;
            this.buildings = [];
            this.registeredColliderIds = [];
            this._disposables = [];
            this._unsubscribers = [];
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

            if (!this.scene) {
                throw new Error('10_map_buildings.js 找不到有效的 Three.js Scene');
            }

            this.clear();

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'IndoorShootingRangeBuildings';
            this.scene.add(this.rootGroup);

            this._buildIndoorRangeStructure();
            this._registerColliders();

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        _bindEvents() {
            if (!EventBus || !Events.GAME_RESET) {
                return;
            }
            this._unsubscribers.push(
                EventBus.on(Events.GAME_RESET, () => {
                    this._registerColliders();
                })
            );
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

            // 1. 室內靶場外殼（左右牆、後牆、前方射擊線後牆與頂蓋）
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

            // 2. 兩側深灰色金字塔形吸音海綿牆面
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

            // 3. 射擊位黑色防彈鋼板與強化玻璃隔間
            const dividerX = [-8.8, -4.4, 0.0, 4.4, 8.8];
            for (let i = 0; i < dividerX.length; i++) {
                const dx = dividerX[i];

                // 下半部黑色防彈鋼板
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

                // 側邊防彈鋼板立柱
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

                // 上半部強化玻璃隔間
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

            // 4. 天花板重型通風管道與傾斜金屬防跳彈擋板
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

            // 5. 靶道盡頭防彈背牆處微弱紅色安全警示燈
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
            const lanes = this.getShootingLanes();
            const result = [];
            for (let i = 0; i < lanes.length; i++) {
                const l = lanes[i];
                result.push({
                    x: clamp(l.x, -9.5, 9.5),
                    y: this._getGroundHeight(l.x, -22.0),
                    z: -22.0
                });
            }
            return result;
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
        RANGE_DIMENSIONS: RANGE_DIMENSIONS,
        SHOOTING_LANES_X: SHOOTING_LANES_X
    };

    TacticalWarfare.MapBuildings = mapBuildingsInstance;
    TacticalWarfare.registerModule('10_map_buildings', moduleExport);
})(window);

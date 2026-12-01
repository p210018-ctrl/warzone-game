/**
 * ============================================================================
 * 26_enemy_soldier_mesh.js
 * 高精度、關節 100% 無縫連接 3D 戰術士兵角色模型：
 * 1. 嚴格強制父子骨骼原點對齊：
 *    pelvis -> thigh -> shin -> foot
 *    spine  -> upperArm -> forearm -> hand
 *    每個關節處配置同色護具球體銜接，杜絕四肢懸空或脫節。
 * 2. 裝備細節：
 *    流線型戰術頭盔、雙筒 NVG、反光護目鏡、戰術耳機、JPC 防彈背心
 *    （帶三個獨立彈匣袋與無線電天線）、迷彩作戰服貼圖、護膝、軍靴與卡賓槍。
 * 3. 每個部位綁定獨立受擊判定（isHead, isTorso, isLimb），無任何省略。
 * ============================================================================
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('26_enemy_soldier_mesh.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const SOLDIER_SPECS = Object.freeze({
        radius: 0.46,
        totalHeight: 1.90,
        pelvisHeight: 0.94,
        spineLength: 0.48,
        headCenterY: 1.62,
        headRadius: 0.16,
        torsoCenterY: 1.18,
        torsoHalfHeight: 0.30,
        thighLength: 0.42,
        shinLength: 0.40,
        upperArmLength: 0.27,
        forearmLength: 0.25,
        palette: Object.freeze({
            camoBase: 0x343b30,
            camoDark: 0x181b18,
            camoTan: 0x7a684c,
            camoOlive: 0x4d5640,
            balaclava: 0x121417,
            fmaHelmet: 0x2a3026,
            fmaRail: 0x171a16,
            nvgHousing: 0x15171b,
            nvgOptic: 0x1d6a54,
            goggleFrame: 0x232721,
            goggleReflect: 0xe39b1b,
            headsetCup: 0x191c20,
            headsetBand: 0x262a30,
            jpcVest: 0x4f573e,
            jpcTrim: 0x85704d,
            pouchOlive: 0x464e37,
            pouchCoyote: 0x786242,
            pouchCharcoal: 0x202328,
            antennaWhip: 0x121417,
            kneePad: 0x635339,
            jointArmor: 0x222620,
            glovePalm: 0x15171b,
            gloveArmor: 0x363025,
            bootUpper: 0x181b20,
            bootSole: 0x0d0e10,
            rifleReceiver: 0x1e2228,
            rifleHandguard: 0x9e7d49,
            rifleBarrel: 0x121417,
            hitFlash: 0xffa07a
        })
    });

    function clampNum(v, lo, hi) {
        if (typeof v !== 'number' || Number.isNaN(v)) return lo;
        if (v < lo) return lo;
        if (v > hi) return hi;
        return v;
    }

    function lerpNum(a, b, t) {
        return a + (b - a) * t;
    }

    function tagHitZone(obj, zoneFlags) {
        if (!obj) return obj;
        const isHead = Boolean(zoneFlags && zoneFlags.isHead);
        const isTorso = Boolean(zoneFlags && zoneFlags.isTorso);
        const isLimb = Boolean(zoneFlags && zoneFlags.isLimb);
        const zoneName = isHead ? 'head' : (isTorso ? 'torso' : 'limb');

        obj.userData = obj.userData || {};
        obj.userData.isHead = isHead;
        obj.userData.isTorso = isTorso;
        obj.userData.isLimb = isLimb;
        obj.userData.hitZone = zoneName;

        if (typeof obj.traverse === 'function') {
            obj.traverse((child) => {
                child.userData = child.userData || {};
                child.userData.isHead = isHead;
                child.userData.isTorso = isTorso;
                child.userData.isLimb = isLimb;
                child.userData.hitZone = zoneName;
            });
        }
        return obj;
    }

    function buildCamoUniformTexture(THREE, texBucket) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        let seed = 48271 >>> 0;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        const patches = [
            [64, 72, 55],
            [36, 41, 32],
            [108, 92, 68],
            [24, 27, 23],
            [84, 90, 68]
        ];

        const cell = 8;
        const img = ctx.createImageData(size, size);
        for (let y = 0; y < size; y += cell) {
            for (let x = 0; x < size; x += cell) {
                const wave = Math.sin(x * 0.045) * Math.cos(y * 0.045);
                let idx = Math.floor(rand() * patches.length);
                if (wave > 0.35) idx = 2;
                else if (wave < -0.35) idx = 3;
                const base = patches[idx];

                for (let dy = 0; dy < cell && y + dy < size; dy++) {
                    for (let dx = 0; dx < cell && x + dx < size; dx++) {
                        const px = x + dx;
                        const py = y + dy;
                        const ripstop = ((px % 4 === 0 || py % 4 === 0) ? 7 : -3);
                        const fold = Math.sin((px + py) * 0.09) * 8 + (rand() - 0.5) * 10;
                        const o = (py * size + px) * 4;
                        img.data[o] = clampNum(base[0] + ripstop + fold, 16, 210);
                        img.data[o + 1] = clampNum(base[1] + ripstop + fold, 16, 210);
                        img.data[o + 2] = clampNum(base[2] + ripstop + fold, 16, 210);
                        img.data[o + 3] = 255;
                    }
                }
            }
        }
        ctx.putImageData(img, 0, 0);

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(2, 2);
        texBucket.push(tex);
        return tex;
    }

    function createEnemyMaterials(THREE, matBucket, texBucket) {
        const p = SOLDIER_SPECS.palette;
        const camoTex = buildCamoUniformTexture(THREE, texBucket);

        const makeMat = (color, roughness, metalness, map, opts) => {
            const extra = opts || {};
            const mat = new THREE.MeshStandardMaterial({
                color: color,
                map: map || null,
                roughness: roughness,
                metalness: metalness,
                emissive: extra.emissive || 0x000000,
                emissiveIntensity: extra.emissiveIntensity || 0,
                side: THREE.DoubleSide
            });
            matBucket.push(mat);
            return mat;
        };

        const hitFlash = new THREE.MeshBasicMaterial({ color: p.hitFlash });
        matBucket.push(hitFlash);

        return {
            camoUniform: makeMat(0xffffff, 0.78, 0.08, camoTex),
            camoDark: makeMat(0xb8bdb2, 0.82, 0.08, camoTex),
            balaclava: makeMat(p.balaclava, 0.90, 0.04, null),
            fmaHelmet: makeMat(p.fmaHelmet, 0.42, 0.45, camoTex),
            fmaRail: makeMat(p.fmaRail, 0.35, 0.68, null),
            nvgHousing: makeMat(p.nvgHousing, 0.28, 0.88, null),
            nvgOptic: makeMat(p.nvgOptic, 0.10, 0.90, null, { emissive: 0x0b3a2c, emissiveIntensity: 0.35 }),
            goggleFrame: makeMat(p.goggleFrame, 0.45, 0.35, null),
            goggleReflect: makeMat(p.goggleReflect, 0.12, 0.82, null, { emissive: 0x3d2300, emissiveIntensity: 0.28 }),
            headsetCup: makeMat(p.headsetCup, 0.40, 0.36, null),
            headsetBand: makeMat(p.headsetBand, 0.48, 0.28, null),
            jpcVest: makeMat(p.jpcVest, 0.66, 0.24, camoTex),
            jpcTrim: makeMat(p.jpcTrim, 0.58, 0.25, null),
            pouchOlive: makeMat(p.pouchOlive, 0.70, 0.20, camoTex),
            pouchCoyote: makeMat(p.pouchCoyote, 0.66, 0.22, null),
            pouchCharcoal: makeMat(p.pouchCharcoal, 0.68, 0.26, null),
            antennaWhip: makeMat(p.antennaWhip, 0.36, 0.78, null),
            kneePad: makeMat(p.kneePad, 0.50, 0.30, null),
            jointArmor: makeMat(p.jointArmor, 0.48, 0.38, null),
            glovePalm: makeMat(p.glovePalm, 0.66, 0.16, null),
            gloveArmor: makeMat(p.gloveArmor, 0.48, 0.32, null),
            bootUpper: makeMat(p.bootUpper, 0.58, 0.24, null),
            bootSole: makeMat(p.bootSole, 0.88, 0.14, null),
            rifleReceiver: makeMat(p.rifleReceiver, 0.30, 0.88, null),
            rifleHandguard: makeMat(p.rifleHandguard, 0.36, 0.72, null),
            rifleBarrel: makeMat(p.rifleBarrel, 0.26, 0.92, null),
            hitFlash: hitFlash
        };
    }

    /**
     * 封閉實心肢段幾何體：原點 (0, 0, 0) 為近端關節中心，沿 -Y 延伸正值 length 至遠端關節中心，
     * 頂部與底部均有實心蓋面，永不中空或法線翻轉。
     */
    function createBoneSegmentGeo(THREE, geoBucket, length, rTopW, rTopT, rBotW, rBotT) {
        const segLen = Math.max(0.01, Math.abs(length));
        const nu = 16;
        const nv = 24;
        const positions = new Float32Array((nu * nv + 2) * 3);
        const uvs = new Float32Array((nu * nv + 2) * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const y = -t * segLen;
            const muscle = 1.0 + 0.055 * Math.sin(t * Math.PI);
            const rw = lerpNum(rTopW, rBotW, t) * muscle;
            const rt = lerpNum(rTopT, rBotT, t) * muscle;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2;
                const c = Math.cos(th);
                const s = Math.sin(th);
                const idx = i * nv + j;
                positions[idx * 3] = rw * c;
                positions[idx * 3 + 1] = y;
                positions[idx * 3 + 2] = rt * s;
                uvs[idx * 2] = j / nv;
                uvs[idx * 2 + 1] = 1 - t;
            }
        }

        for (let i = 0; i < nu - 1; i++) {
            for (let j = 0; j < nv; j++) {
                const jn = (j + 1) % nv;
                const a = i * nv + j;
                const b = (i + 1) * nv + j;
                const c = (i + 1) * nv + jn;
                const d = i * nv + jn;
                indices.push(a, d, b, b, d, c);
            }
        }

        const topIdx = nu * nv;
        const botIdx = nu * nv + 1;
        positions[topIdx * 3] = 0;
        positions[topIdx * 3 + 1] = 0;
        positions[topIdx * 3 + 2] = 0;
        positions[botIdx * 3] = 0;
        positions[botIdx * 3 + 1] = -segLen;
        positions[botIdx * 3 + 2] = 0;

        for (let j = 0; j < nv; j++) {
            const jn = (j + 1) % nv;
            indices.push(topIdx, j, jn);
            const bA = (nu - 1) * nv + j;
            const bB = (nu - 1) * nv + jn;
            indices.push(botIdx, bB, bA);
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    function createEnemyGeometries(THREE, geoBucket) {
        const track = (g) => {
            geoBucket.push(g);
            return g;
        };

        return {
            pelvisGeo: track(new THREE.BoxGeometry(0.36, 0.14, 0.24)),
            spineGeo: track(createBoneSegmentGeo(THREE, geoBucket, SOLDIER_SPECS.spineLength, 0.185, 0.140, 0.215, 0.160)),
            jpcFrontGeo: track(new THREE.BoxGeometry(0.34, 0.34, 0.042)),
            jpcBackGeo: track(new THREE.BoxGeometry(0.35, 0.36, 0.042)),
            jpcSideGeo: track(new THREE.BoxGeometry(0.035, 0.26, 0.28)),
            magPouchGeo: track(new THREE.BoxGeometry(0.086, 0.135, 0.046)),
            thighGeo: track(createBoneSegmentGeo(THREE, geoBucket, SOLDIER_SPECS.thighLength, 0.088, 0.082, 0.070, 0.066)),
            shinGeo: track(createBoneSegmentGeo(THREE, geoBucket, SOLDIER_SPECS.shinLength, 0.068, 0.064, 0.052, 0.048)),
            upperArmGeo: track(createBoneSegmentGeo(THREE, geoBucket, SOLDIER_SPECS.upperArmLength, 0.062, 0.058, 0.052, 0.048)),
            forearmGeo: track(createBoneSegmentGeo(THREE, geoBucket, SOLDIER_SPECS.forearmLength, 0.052, 0.048, 0.042, 0.038)),
            jointSphereGeo: track(new THREE.SphereGeometry(0.056, 14, 12)),
            smallJointSphereGeo: track(new THREE.SphereGeometry(0.046, 14, 12)),
            bootSoleGeo: track(new THREE.BoxGeometry(0.118, 0.026, 0.275)),
            bootUpperGeo: track(new THREE.BoxGeometry(0.106, 0.125, 0.225)),
            fingerGeo: track(new THREE.BoxGeometry(0.012, 0.012, 0.028))
        };
    }

    function buildGloveHand(THREE, parent, g, m, sideSign) {
        const hand = new THREE.Group();
        hand.name = sideSign > 0 ? 'hand_right' : 'hand_left';
        parent.add(hand);

        const wristGuard = new THREE.Mesh(g.smallJointSphereGeo, m.jointArmor);
        wristGuard.scale.set(0.96, 0.76, 0.96);
        wristGuard.castShadow = true;
        hand.add(wristGuard);

        const palm = new THREE.Mesh(
            new THREE.BoxGeometry(0.076, 0.028, 0.082),
            m.glovePalm
        );
        palm.position.set(0, -0.004, -0.040);
        palm.castShadow = true;
        hand.add(palm);

        for (let i = 0; i < 4; i++) {
            const xOff = (-1.5 + i) * 0.017;
            const knuckle = new THREE.Mesh(
                new THREE.BoxGeometry(0.015, 0.012, 0.015),
                m.gloveArmor
            );
            knuckle.position.set(xOff, 0.011, -0.075);
            knuckle.castShadow = true;
            hand.add(knuckle);

            const finger = new THREE.Mesh(g.fingerGeo, m.glovePalm);
            finger.position.set(xOff, -0.008, -0.088);
            finger.rotation.x = 0.85;
            hand.add(finger);
        }

        const thumb = new THREE.Mesh(g.fingerGeo, m.gloveArmor);
        thumb.position.set(sideSign * 0.038, 0.002, -0.038);
        thumb.rotation.set(0.55, sideSign * -0.55, sideSign * 0.28);
        hand.add(thumb);

        return hand;
    }

    function buildCarbineRifle(THREE, g, m) {
        const gun = new THREE.Group();
        gun.name = 'SoldierCarbineWeapon';

        // 上下機匣
        const receiver = new THREE.Mesh(
            new THREE.BoxGeometry(0.044, 0.052, 0.22),
            m.rifleReceiver
        );
        receiver.position.set(0, 0.015, -0.02);
        receiver.castShadow = true;
        gun.add(receiver);

        // 頂部導軌與全息/紅點瞄具
        const topRail = new THREE.Mesh(
            new THREE.BoxGeometry(0.024, 0.010, 0.34),
            m.rifleBarrel
        );
        topRail.position.set(0, 0.044, -0.14);
        gun.add(topRail);

        const opticHousing = new THREE.Mesh(
            new THREE.BoxGeometry(0.036, 0.032, 0.068),
            m.rifleReceiver
        );
        opticHousing.position.set(0, 0.062, -0.045);
        opticHousing.castShadow = true;
        gun.add(opticHousing);

        // 戰術護木
        const handguard = new THREE.Mesh(
            new THREE.BoxGeometry(0.048, 0.048, 0.28),
            m.rifleHandguard
        );
        handguard.position.set(0, 0.016, -0.265);
        handguard.castShadow = true;
        gun.add(handguard);

        // 槍管與消焰器
        const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.010, 0.012, 0.15, 12).rotateX(Math.PI / 2),
            m.rifleBarrel
        );
        barrel.position.set(0, 0.016, -0.475);
        barrel.castShadow = true;
        gun.add(barrel);

        const muzzle = new THREE.Mesh(
            new THREE.CylinderGeometry(0.013, 0.013, 0.035, 12).rotateX(Math.PI / 2),
            m.rifleReceiver
        );
        muzzle.position.set(0, 0.016, -0.555);
        gun.add(muzzle);

        // 伸縮槍托（向 +Z 後方延伸）
        const bufferTube = new THREE.Mesh(
            new THREE.CylinderGeometry(0.015, 0.015, 0.14, 12).rotateX(Math.PI / 2),
            m.rifleBarrel
        );
        bufferTube.position.set(0, 0.016, 0.14);
        gun.add(bufferTube);

        const stock = new THREE.Mesh(
            new THREE.BoxGeometry(0.044, 0.096, 0.15),
            m.rifleHandguard
        );
        stock.position.set(0, -0.006, 0.215);
        stock.castShadow = true;
        gun.add(stock);

        // 握把與彈匣
        const grip = new THREE.Mesh(
            new THREE.BoxGeometry(0.032, 0.078, 0.042),
            m.rifleReceiver
        );
        grip.position.set(0, -0.048, 0.032);
        grip.rotation.x = 0.24;
        grip.castShadow = true;
        gun.add(grip);

        const mag = new THREE.Mesh(
            new THREE.BoxGeometry(0.034, 0.125, 0.060),
            m.rifleBarrel
        );
        mag.position.set(0, -0.068, -0.055);
        mag.rotation.x = 0.14;
        mag.castShadow = true;
        gun.add(mag);

        return gun;
    }

    class SoldierRigEntity {
        constructor(id, scene, materials, geometries, spawnPos) {
            const THREE = global.THREE;
            this.id = id || ('enemy_' + Math.random().toString(36).slice(2, 8));
            this.scene = scene;
            this.materials = materials;
            this.geometries = geometries;

            this.position = {
                x: spawnPos && typeof spawnPos.x === 'number' ? spawnPos.x : 0,
                y: spawnPos && typeof spawnPos.y === 'number' ? spawnPos.y : 0,
                z: spawnPos && typeof spawnPos.z === 'number' ? spawnPos.z : -18
            };
            this.yaw = spawnPos && typeof spawnPos.yaw === 'number' ? spawnPos.yaw : 0;

            this.alive = true;
            this.isCrouching = false;
            this.isPeeking = false;
            this.peekSide = 1;
            this.nvgDeployed = false;
            this._peekBlend = 0;
            this._nvgBlend = 0;
            this._walkPhase = Math.random() * Math.PI * 2;
            this._idlePhase = Math.random() * Math.PI * 2;
            this._hitFlashTimer = 0;
            this._deathTimer = 0;

            this._headParts = [];
            this._torsoParts = [];
            this._limbParts = [];
            this._flashTargets = [];

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'EnemySoldier_' + this.id;
            this.rootGroup.position.set(this.position.x, this.position.y, this.position.z);
            this.rootGroup.rotation.y = this.yaw;

            this._buildHierarchy();

            if (this.scene) {
                this.scene.add(this.rootGroup);
            }
        }

        _registerZoneMesh(mesh, zone, origMat) {
            if (!mesh) return mesh;
            const flags = {
                isHead: zone === 'head',
                isTorso: zone === 'torso',
                isLimb: zone === 'limb'
            };
            tagHitZone(mesh, flags);
            if (zone === 'head') this._headParts.push(mesh);
            else if (zone === 'torso') this._torsoParts.push(mesh);
            else this._limbParts.push(mesh);

            if (origMat) {
                this._flashTargets.push({ mesh: mesh, origMat: origMat });
            }
            return mesh;
        }

        _buildHierarchy() {
            const THREE = global.THREE;
            const m = this.materials;
            const g = this.geometries;
            const s = SOLDIER_SPECS;

            // =========================================================================
            // 1. 骨盆原點 pelvis (y = pelvisHeight)
            // =========================================================================
            this.pelvis = new THREE.Group();
            this.pelvis.name = 'pelvis';
            this.pelvis.position.set(0, s.pelvisHeight, 0);
            this.rootGroup.add(this.pelvis);

            const pelvisMesh = this._registerZoneMesh(
                new THREE.Mesh(g.pelvisGeo, m.camoDark),
                'torso',
                m.camoDark
            );
            pelvisMesh.castShadow = true;
            pelvisMesh.receiveShadow = true;
            this.pelvis.add(pelvisMesh);

            // 戰術腰帶與側掛雜物包
            const dutyBelt = this._registerZoneMesh(
                new THREE.Mesh(new THREE.BoxGeometry(0.375, 0.045, 0.255), m.pouchCharcoal),
                'torso',
                m.pouchCharcoal
            );
            dutyBelt.position.set(0, 0.04, 0);
            dutyBelt.castShadow = true;
            this.pelvis.add(dutyBelt);

            // =========================================================================
            // 2. 下肢鏈：pelvis -> thigh -> (膝關節護具球體) -> shin -> (踝關節護具球體) -> foot
            // =========================================================================
            const buildLegChain = (sideSign) => {
                const sideName = sideSign > 0 ? 'right' : 'left';

                // 髖關節護具球體
                const hipSphere = this._registerZoneMesh(
                    new THREE.Mesh(g.jointSphereGeo, m.jointArmor),
                    'limb',
                    m.jointArmor
                );
                hipSphere.position.set(sideSign * 0.115, -0.03, 0);
                hipSphere.castShadow = true;
                this.pelvis.add(hipSphere);

                // thigh 原點對齊髖關節中心
                const thigh = new THREE.Group();
                thigh.name = sideName + '_thigh';
                thigh.position.set(sideSign * 0.115, -0.03, 0);
                this.pelvis.add(thigh);

                const thighMesh = this._registerZoneMesh(
                    new THREE.Mesh(g.thighGeo, m.camoUniform),
                    'limb',
                    m.camoUniform
                );
                thighMesh.castShadow = true;
                thighMesh.receiveShadow = true;
                thigh.add(thighMesh);

                // shin 原點精準對齊 thigh 末端 (0, -thighLength, 0)
                const shin = new THREE.Group();
                shin.name = sideName + '_shin';
                shin.position.set(0, -s.thighLength, 0);
                thigh.add(shin);

                // 膝關節同色護具球體 + 戰術護膝板
                const kneeSphere = this._registerZoneMesh(
                    new THREE.Mesh(g.jointSphereGeo, m.jointArmor),
                    'limb',
                    m.jointArmor
                );
                kneeSphere.castShadow = true;
                shin.add(kneeSphere);

                const kneeCap = this._registerZoneMesh(
                    new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.102, 0.046), m.kneePad),
                    'limb',
                    m.kneePad
                );
                kneeCap.position.set(0, -0.01, -0.060);
                kneeCap.castShadow = true;
                shin.add(kneeCap);

                const shinMesh = this._registerZoneMesh(
                    new THREE.Mesh(g.shinGeo, m.camoUniform),
                    'limb',
                    m.camoUniform
                );
                shinMesh.castShadow = true;
                shinMesh.receiveShadow = true;
                shin.add(shinMesh);

                // foot 原點精準對齊 shin 末端 (0, -shinLength, 0)
                const foot = new THREE.Group();
                foot.name = sideName + '_foot';
                foot.position.set(0, -s.shinLength, 0);
                shin.add(foot);

                // 踝關節同色護具球體
                const ankleSphere = this._registerZoneMesh(
                    new THREE.Mesh(g.smallJointSphereGeo, m.jointArmor),
                    'limb',
                    m.jointArmor
                );
                ankleSphere.castShadow = true;
                foot.add(ankleSphere);

                const bootUpper = this._registerZoneMesh(
                    new THREE.Mesh(g.bootUpperGeo, m.bootUpper),
                    'limb',
                    m.bootUpper
                );
                bootUpper.position.set(0, -0.055, -0.025);
                bootUpper.castShadow = true;
                foot.add(bootUpper);

                const bootSole = this._registerZoneMesh(
                    new THREE.Mesh(g.bootSoleGeo, m.bootSole),
                    'limb',
                    m.bootSole
                );
                bootSole.position.set(0, -0.115, -0.015);
                bootSole.castShadow = true;
                foot.add(bootSole);

                return { thigh, shin, foot };
            };

            const leftLeg = buildLegChain(-1);
            const rightLeg = buildLegChain(1);
            this.leftLegPivot = leftLeg.thigh;
            this.rightLegPivot = rightLeg.thigh;
            this.leftShinPivot = leftLeg.shin;
            this.rightShinPivot = rightLeg.shin;
            this.leftFootPivot = leftLeg.foot;
            this.rightFootPivot = rightLeg.foot;

            // 戰鬥站姿微開步
            this.leftLegPivot.rotation.set(0, 0.08, -0.05);
            this.rightLegPivot.rotation.set(0, -0.08, 0.05);

            // =========================================================================
            // 3. 軀幹鏈：pelvis -> spine（向上延伸 +Y 至 s.spineLength，含 JPC 背心、3 彈匣袋、天線）
            // =========================================================================
            this.spine = new THREE.Group();
            this.spine.name = 'spine';
            this.spine.position.set(0, 0.05, 0);
            this.pelvis.add(this.spine);

            // 軀幹 mesh 向上延伸，底部對齊 spine 原點 (0, 0, 0)，頂部在 (0, +spineLength, 0)
            const torsoMesh = this._registerZoneMesh(
                new THREE.Mesh(g.spineGeo, m.camoUniform),
                'torso',
                m.camoUniform
            );
            torsoMesh.rotation.x = Math.PI;
            torsoMesh.position.set(0, s.spineLength, 0);
            torsoMesh.castShadow = true;
            torsoMesh.receiveShadow = true;
            this.spine.add(torsoMesh);

            // JPC 防彈背心主體（前胸板、後背板、兩側側翼與肩帶）
            const jpcGroup = new THREE.Group();
            jpcGroup.name = 'JpcPlateCarrier';
            jpcGroup.position.set(0, s.spineLength * 0.54, 0);
            this.spine.add(jpcGroup);

            const jpcFront = this._registerZoneMesh(
                new THREE.Mesh(g.jpcFrontGeo, m.jpcVest),
                'torso',
                m.jpcVest
            );
            jpcFront.position.set(0, 0, -0.158);
            jpcFront.castShadow = true;
            jpcGroup.add(jpcFront);

            const jpcBack = this._registerZoneMesh(
                new THREE.Mesh(g.jpcBackGeo, m.jpcVest),
                'torso',
                m.jpcVest
            );
            jpcBack.position.set(0, 0.01, 0.158);
            jpcBack.castShadow = true;
            jpcGroup.add(jpcBack);

            for (const side of [-1, 1]) {
                const sideCummerbund = this._registerZoneMesh(
                    new THREE.Mesh(g.jpcSideGeo, m.pouchCharcoal),
                    'torso',
                    m.pouchCharcoal
                );
                sideCummerbund.position.set(side * 0.186, -0.025, 0);
                sideCummerbund.castShadow = true;
                jpcGroup.add(sideCummerbund);

                const shoulderStrap = this._registerZoneMesh(
                    new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.026, 0.34), m.jpcTrim),
                    'torso',
                    m.jpcTrim
                );
                shoulderStrap.position.set(side * 0.11, 0.175, 0);
                shoulderStrap.castShadow = true;
                jpcGroup.add(shoulderStrap);
            }

            // JPC 前胸三個獨立彈匣袋
            const pouchMats = [m.pouchOlive, m.pouchCoyote, m.pouchOlive];
            for (let pIdx = -1; pIdx <= 1; pIdx++) {
                const mat = pouchMats[pIdx + 1];
                const pouch = this._registerZoneMesh(
                    new THREE.Mesh(g.magPouchGeo, mat),
                    'torso',
                    mat
                );
                pouch.name = 'JpcMagPouch_' + (pIdx + 2);
                pouch.position.set(pIdx * 0.098, -0.072, -0.194);
                pouch.castShadow = true;
                jpcGroup.add(pouch);

                const flapTab = this._registerZoneMesh(
                    new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.018, 0.016), m.jpcTrim),
                    'torso',
                    m.jpcTrim
                );
                flapTab.position.set(pIdx * 0.098, -0.010, -0.215);
                jpcGroup.add(flapTab);
            }

            // 無線電機體與鞭狀天線（位於背心左後側）
            const radioBody = this._registerZoneMesh(
                new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.125, 0.042), m.pouchCharcoal),
                'torso',
                m.pouchCharcoal
            );
            radioBody.position.set(-0.185, 0.04, 0.11);
            radioBody.castShadow = true;
            jpcGroup.add(radioBody);

            const antennaMast = this._registerZoneMesh(
                new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.007, 0.36, 10), m.antennaWhip),
                'torso',
                m.antennaWhip
            );
            antennaMast.name = 'RadioAntenna';
            antennaMast.position.set(-0.195, 0.25, 0.11);
            antennaMast.rotation.z = 0.08;
            antennaMast.castShadow = true;
            jpcGroup.add(antennaMast);

            // =========================================================================
            // 4. 頭部與裝備：spine 頂端 (0, +spineLength, 0) -> head
            // =========================================================================
            this.headGroup = new THREE.Group();
            this.headGroup.name = 'head';
            this.headGroup.position.set(0, s.spineLength + 0.04, 0);
            this.spine.add(this.headGroup);

            const neck = this._registerZoneMesh(
                new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.088, 0.10, 14), m.balaclava),
                'head',
                m.balaclava
            );
            neck.position.set(0, -0.04, 0);
            this.headGroup.add(neck);

            this.headMesh = this._registerZoneMesh(
                new THREE.Mesh(new THREE.SphereGeometry(0.124, 20, 16), m.balaclava),
                'head',
                m.balaclava
            );
            this.headMesh.scale.set(0.95, 1.05, 1.02);
            this.headMesh.position.set(0, 0.06, 0);
            this.headMesh.castShadow = true;
            this.headGroup.add(this.headMesh);

            // 流線型戰術頭盔
            const fmaGroup = new THREE.Group();
            fmaGroup.name = 'FmaTacticalHelmet';
            fmaGroup.position.set(0, 0.095, 0.005);
            this.headGroup.add(fmaGroup);

            const helmetShell = this._registerZoneMesh(
                new THREE.Mesh(
                    new THREE.SphereGeometry(0.144, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.58),
                    m.fmaHelmet
                ),
                'head',
                m.fmaHelmet
            );
            helmetShell.scale.set(1.02, 1.0, 1.12);
            helmetShell.castShadow = true;
            fmaGroup.add(helmetShell);

            for (const side of [-1, 1]) {
                const arcRail = this._registerZoneMesh(
                    new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.024, 0.14), m.fmaRail),
                    'head',
                    m.fmaRail
                );
                arcRail.position.set(side * 0.144, 0.005, -0.01);
                fmaGroup.add(arcRail);
            }

            // 前額 NVG 底座與雙筒夜視儀
            const nvgMount = this._registerZoneMesh(
                new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.036, 0.028), m.fmaRail),
                'head',
                m.fmaRail
            );
            nvgMount.position.set(0, 0.014, -0.154);
            fmaGroup.add(nvgMount);

            this.nvgPivot = new THREE.Group();
            this.nvgPivot.name = 'NvgBinocularsPivot';
            this.nvgPivot.position.set(0, 0.028, -0.158);
            this.nvgPivot.rotation.x = -0.62;
            fmaGroup.add(this.nvgPivot);

            for (const side of [-1, 1]) {
                const pod = this._registerZoneMesh(
                    new THREE.Mesh(
                        new THREE.CylinderGeometry(0.019, 0.021, 0.072, 12).rotateX(Math.PI / 2),
                        m.nvgHousing
                    ),
                    'head',
                    m.nvgHousing
                );
                pod.position.set(side * 0.028, 0, -0.036);
                pod.castShadow = true;
                this.nvgPivot.add(pod);

                const lens = this._registerZoneMesh(
                    new THREE.Mesh(
                        new THREE.CylinderGeometry(0.015, 0.015, 0.008, 12).rotateX(Math.PI / 2),
                        m.nvgOptic
                    ),
                    'head',
                    m.nvgOptic
                );
                lens.position.set(side * 0.028, 0, -0.073);
                this.nvgPivot.add(lens);
            }

            // 反光戰術護目鏡
            const goggleGroup = new THREE.Group();
            goggleGroup.name = 'ReflectiveGoggles';
            goggleGroup.position.set(0, 0.068, -0.120);
            this.headGroup.add(goggleGroup);

            const gFrame = this._registerZoneMesh(
                new THREE.Mesh(new THREE.BoxGeometry(0.198, 0.050, 0.042), m.goggleFrame),
                'head',
                m.goggleFrame
            );
            gFrame.castShadow = true;
            goggleGroup.add(gFrame);

            const gLens = this._registerZoneMesh(
                new THREE.Mesh(new THREE.BoxGeometry(0.176, 0.034, 0.010), m.goggleReflect),
                'head',
                m.goggleReflect
            );
            gLens.position.set(0, 0, -0.020);
            goggleGroup.add(gLens);

            // 戰術耳機（耳罩 + 頭頂弓形頭帶）
            const headsetBand = this._registerZoneMesh(
                new THREE.Mesh(
                    new THREE.TorusGeometry(0.134, 0.008, 8, 24, Math.PI),
                    m.headsetBand
                ),
                'head',
                m.headsetBand
            );
            headsetBand.position.set(0, 0.075, 0.025);
            headsetBand.rotation.y = Math.PI * 0.5;
            this.headGroup.add(headsetBand);

            for (const side of [-1, 1]) {
                const earCup = this._registerZoneMesh(
                    new THREE.Mesh(
                        new THREE.CylinderGeometry(0.044, 0.044, 0.026, 16).rotateZ(Math.PI / 2),
                        m.headsetCup
                    ),
                    'head',
                    m.headsetCup
                );
                earCup.position.set(side * 0.134, 0.055, 0.015);
                earCup.castShadow = true;
                this.headGroup.add(earCup);
            }

            // =========================================================================
            // 5. 上肢鏈：spine -> upperArm -> (肘護具球體) -> forearm -> (腕護具球體) -> hand
            // =========================================================================
            const buildArmChain = (sideSign) => {
                const sideName = sideSign > 0 ? 'right' : 'left';

                // 肩關節同色護具球體
                const shoulderSphere = this._registerZoneMesh(
                    new THREE.Mesh(g.jointSphereGeo, m.jointArmor),
                    'limb',
                    m.jointArmor
                );
                shoulderSphere.position.set(sideSign * 0.225, s.spineLength - 0.05, 0);
                shoulderSphere.castShadow = true;
                this.spine.add(shoulderSphere);

                // upperArm 原點對齊肩關節中心（沿 -Y 延伸 upperArmLength）
                const upperArm = new THREE.Group();
                upperArm.name = sideName + '_upperArm';
                upperArm.position.set(sideSign * 0.225, s.spineLength - 0.05, 0);
                this.spine.add(upperArm);

                const upperArmMesh = this._registerZoneMesh(
                    new THREE.Mesh(g.upperArmGeo, m.camoUniform),
                    'limb',
                    m.camoUniform
                );
                upperArmMesh.castShadow = true;
                upperArmMesh.receiveShadow = true;
                upperArm.add(upperArmMesh);

                // forearm 原點精準對齊 upperArm 末端 (0, -upperArmLength, 0)
                const forearm = new THREE.Group();
                forearm.name = sideName + '_forearm';
                forearm.position.set(0, -s.upperArmLength, 0);
                upperArm.add(forearm);

                // 肘關節同色護具球體
                const elbowSphere = this._registerZoneMesh(
                    new THREE.Mesh(g.smallJointSphereGeo, m.jointArmor),
                    'limb',
                    m.jointArmor
                );
                elbowSphere.castShadow = true;
                forearm.add(elbowSphere);

                const forearmMesh = this._registerZoneMesh(
                    new THREE.Mesh(g.forearmGeo, m.camoDark),
                    'limb',
                    m.camoDark
                );
                forearmMesh.castShadow = true;
                forearmMesh.receiveShadow = true;
                forearm.add(forearmMesh);

                // hand 原點精準對齊 forearm 末端 (0, -forearmLength, 0)
                const hand = new THREE.Group();
                hand.name = sideName + '_hand';
                hand.position.set(0, -s.forearmLength, 0);
                forearm.add(hand);

                const gloveMesh = buildGloveHand(THREE, hand, g, m, sideSign);
                this._registerZoneMesh(gloveMesh, 'limb', m.glovePalm);

                return { upperArm, forearm, hand };
            };

            const leftArm = buildArmChain(-1);
            const rightArm = buildArmChain(1);
            this.leftArmPivot = leftArm.upperArm;
            this.rightArmPivot = rightArm.upperArm;
            this.leftForearmPivot = leftArm.forearm;
            this.rightForearmPivot = rightArm.forearm;
            this.leftHandPivot = leftArm.hand;
            this.rightHandPivot = rightArm.hand;

            // 步槍掛在胸前偏右上方（槍托靠右肩/胸前，槍管指向 -Z 前方）
            this.weaponGroup = buildCarbineRifle(THREE, g, m);
            this.weaponGroup.position.set(0.08, s.spineLength - 0.14, -0.25);
            this.weaponGroup.rotation.set(0.05, -0.06, 0.04);
            this._registerZoneMesh(this.weaponGroup, 'limb', m.rifleReceiver);
            this.spine.add(this.weaponGroup);

            // 將雙臂與前臂精準對齊步槍握把與護木（正值 rotation.x 使 -Y 肢段向前 -Z 抬起與屈肘）
            this._applyWeaponGripPose(0);
        }

        _applyWeaponGripPose(breathOffset) {
            const b = typeof breathOffset === 'number' ? breathOffset : 0;

            // 右臂：上臂向前抬起並略微外展，前臂向內屈肘握住槍身/握把
            this.rightArmPivot.rotation.set(1.08 + b * 0.4, -0.18, -0.14);
            this.rightForearmPivot.rotation.set(0.95, 0.35, -0.12);
            this.rightHandPivot.rotation.set(-0.35, 0.15, 0);

            // 左臂：上臂向前斜伸，前臂向內交叉托住護木前方
            this.leftArmPivot.rotation.set(1.14 + b * 0.4, 0.32, 0.18);
            this.leftForearmPivot.rotation.set(0.88, -0.52, 0.16);
            this.leftHandPivot.rotation.set(-0.30, -0.25, 0);

            if (this.weaponGroup) {
                this.weaponGroup.position.set(0.08, SOLDIER_SPECS.spineLength - 0.14 + b * 0.008, -0.25);
            }
        }

        getPartHitInfo(obj) {
            let cur = obj;
            let guard = 0;
            while (cur && guard < 16) {
                if (cur.userData && (cur.userData.isHead || cur.userData.isTorso || cur.userData.isLimb)) {
                    return {
                        isHead: Boolean(cur.userData.isHead),
                        isTorso: Boolean(cur.userData.isTorso),
                        isLimb: Boolean(cur.userData.isLimb),
                        hitZone: cur.userData.hitZone || 'limb',
                        enemy: this
                    };
                }
                cur = cur.parent;
                guard++;
            }
            return {
                isHead: false,
                isTorso: true,
                isLimb: false,
                hitZone: 'torso',
                enemy: this
            };
        }

        triggerHitFlash() {
            this._hitFlashTimer = 0.09;
            if (!this.materials || !this.materials.hitFlash) return;
            for (let i = 0; i < this._flashTargets.length; i++) {
                const item = this._flashTargets[i];
                if (item && item.mesh && item.mesh.material) {
                    item.mesh.material = this.materials.hitFlash;
                }
            }
        }

        _restoreFlashMaterials() {
            for (let i = 0; i < this._flashTargets.length; i++) {
                const item = this._flashTargets[i];
                if (item && item.mesh && item.origMat) {
                    item.mesh.material = item.origMat;
                }
            }
        }

        markDead() {
            this.alive = false;
            this._deathTimer = 0;
        }

        setPose(x, y, z, yaw, isCrouching, isPeeking, peekSide, nvgDeployed) {
            this.position.x = x;
            this.position.y = y;
            this.position.z = z;
            if (typeof yaw === 'number') this.yaw = yaw;
            if (typeof isCrouching === 'boolean') this.isCrouching = isCrouching;
            if (typeof isPeeking === 'boolean') this.isPeeking = isPeeking;
            if (typeof peekSide === 'number' && peekSide !== 0) {
                this.peekSide = peekSide > 0 ? 1 : -1;
            }
            if (typeof nvgDeployed === 'boolean') this.nvgDeployed = nvgDeployed;
        }

        update(deltaTime, moveSpeed) {
            const dt = clampNum(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);

            if (this._hitFlashTimer > 0) {
                this._hitFlashTimer = Math.max(0, this._hitFlashTimer - dt);
                if (this._hitFlashTimer <= 0) {
                    this._restoreFlashMaterials();
                }
            }

            if (!this.alive) {
                this._deathTimer += dt;
                this.pelvis.rotation.x = -Math.min(Math.PI * 0.5, this._deathTimer * 6.5);
                if (this._deathTimer > 1.4) {
                    this.rootGroup.visible = false;
                }
                return;
            }

            this.rootGroup.visible = true;
            this.rootGroup.position.set(this.position.x, this.position.y, this.position.z);
            this.rootGroup.rotation.y = this.yaw;

            const crouchY = this.isCrouching ? -0.24 : 0;
            this.pelvis.position.y = lerpNum(this.pelvis.position.y, SOLDIER_SPECS.pelvisHeight + crouchY, 1 - Math.exp(-12 * dt));

            const peekTarget = this.isPeeking ? 1.0 : 0.0;
            this._peekBlend = lerpNum(this._peekBlend, peekTarget, 1 - Math.exp(-14 * dt));
            const pDir = this.peekSide >= 0 ? 1 : -1;
            this.spine.position.x = pDir * 0.08 * this._peekBlend;
            this.spine.rotation.z = -pDir * 0.12 * this._peekBlend;

            const nvgTarget = this.nvgDeployed ? 1.0 : 0.0;
            this._nvgBlend = lerpNum(this._nvgBlend, nvgTarget, 1 - Math.exp(-12 * dt));
            if (this.nvgPivot) {
                this.nvgPivot.rotation.x = lerpNum(-0.62, 0.05, this._nvgBlend);
            }

            this._idlePhase += 2.2 * dt;
            const breath = Math.sin(this._idlePhase) * 0.025;
            this._applyWeaponGripPose(breath);

            const spd = typeof moveSpeed === 'number' ? moveSpeed : 0;
            if (spd > 0.25) {
                this._walkPhase += (5.2 + spd * 1.2) * dt;
                const swing = Math.sin(this._walkPhase) * clampNum(spd * 0.09, 0.05, 0.28);
                this.leftLegPivot.rotation.x = swing;
                this.rightLegPivot.rotation.x = -swing;
                this.leftShinPivot.rotation.x = Math.max(0, -swing) * 0.65;
                this.rightShinPivot.rotation.x = Math.max(0, swing) * 0.65;
            } else {
                const rest = Math.exp(-10 * dt);
                this.leftLegPivot.rotation.x *= rest;
                this.rightLegPivot.rotation.x *= rest;
                this.leftShinPivot.rotation.x *= rest;
                this.rightShinPivot.rotation.x *= rest;
            }
        }

        getHitVolumes() {
            const crouchOffset = this.isCrouching ? -0.24 : 0;
            const peekX = this.position.x + (this.peekSide >= 0 ? 1 : -1) * 0.08 * this._peekBlend;
            return {
                id: this.id,
                alive: this.alive,
                radius: SOLDIER_SPECS.radius,
                position: { x: this.position.x, y: this.position.y, z: this.position.z },
                head: {
                    isHead: true,
                    isTorso: false,
                    isLimb: false,
                    x: peekX,
                    y: this.position.y + SOLDIER_SPECS.headCenterY + crouchOffset,
                    z: this.position.z,
                    radius: SOLDIER_SPECS.headRadius
                },
                torso: {
                    isHead: false,
                    isTorso: true,
                    isLimb: false,
                    minY: this.position.y + 0.84 + crouchOffset,
                    maxY: this.position.y + 1.48 + crouchOffset,
                    radius: 0.24
                },
                limbs: {
                    isHead: false,
                    isTorso: false,
                    isLimb: true,
                    minY: this.position.y + 0.0,
                    maxY: this.position.y + 1.42 + crouchOffset,
                    radius: SOLDIER_SPECS.radius
                }
            };
        }

        dispose() {
            if (this.rootGroup && this.rootGroup.parent) {
                this.rootGroup.parent.remove(this.rootGroup);
            }
            this.rootGroup = null;
        }
    }

    class EnemySoldierMesh {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.entities = new Map();
            this._materials = null;
            this._geometries = [];
            this._textures = [];
            this._unsubscribers = [];
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('26_enemy_soldier_mesh.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;
            if (!this.scene) {
                throw new Error('26_enemy_soldier_mesh.js 找不到有效的 Three.js Scene');
            }

            this.clearAll();
            this._materials = createEnemyMaterials(THREE, [], this._textures);
            this._geometries = [];
            this._geometriesBundle = createEnemyGeometries(THREE, this._geometries);

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }
            return this;
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            if (Events.ENEMY_HIT) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!id) return;
                        const ent = this.entities.get(id);
                        if (ent && ent.alive) ent.triggerHitFlash();
                    })
                );
            }

            if (Events.ENEMY_KILL) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_KILL, (payload) => {
                        const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!id) return;
                        const ent = this.entities.get(id);
                        if (ent) ent.markDead();
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this.clearAll();
                    })
                );
            }
        }

        _syncEntityFromExternalSources(ent) {
            const sources = [TacticalWarfare.EnemyWarzoneLocomotion, TacticalWarfare.EnemyTacticalAI];
            for (let i = 0; i < sources.length; i++) {
                const src = sources[i];
                if (!src) continue;
                let rec = null;
                if (typeof src.getEnemyState === 'function') rec = src.getEnemyState(ent.id);
                else if (src.states && typeof src.states.get === 'function') rec = src.states.get(ent.id);
                else if (src.enemies && typeof src.enemies.get === 'function') rec = src.enemies.get(ent.id);
                else if (Array.isArray(src.enemies)) rec = src.enemies.find((item) => item && item.id === ent.id) || null;

                if (rec) {
                    const pos = rec.position || rec.pos || rec;
                    if (pos && typeof pos.x === 'number' && typeof pos.z === 'number') {
                        ent.position.x = pos.x;
                        ent.position.y = typeof pos.y === 'number' ? pos.y : ent.position.y;
                        ent.position.z = pos.z;
                    }
                    if (typeof rec.yaw === 'number') ent.yaw = rec.yaw;
                    if (typeof rec.isCrouching === 'boolean') ent.isCrouching = rec.isCrouching;
                    if (typeof rec.isPeeking === 'boolean') ent.isPeeking = rec.isPeeking;
                    else if (typeof rec.peek === 'boolean') ent.isPeeking = rec.peek;
                    if (typeof rec.peekSide === 'number' && rec.peekSide !== 0) ent.peekSide = rec.peekSide > 0 ? 1 : -1;
                    if (typeof rec.nvgDeployed === 'boolean') ent.nvgDeployed = rec.nvgDeployed;
                    if (typeof rec.alive === 'boolean' && !rec.alive && ent.alive) ent.markDead();
                    return typeof rec.speed === 'number' ? rec.speed : null;
                }
            }

            if (GameState && typeof GameState.get === 'function') {
                const list = GameState.get('enemies.list', null);
                if (Array.isArray(list)) {
                    const item = list.find((e) => e && e.id === ent.id);
                    if (item && item.position) {
                        ent.position.x = typeof item.position.x === 'number' ? item.position.x : ent.position.x;
                        ent.position.y = typeof item.position.y === 'number' ? item.position.y : ent.position.y;
                        ent.position.z = typeof item.position.z === 'number' ? item.position.z : ent.position.z;
                        if (typeof item.yaw === 'number') ent.yaw = item.yaw;
                        return typeof item.speed === 'number' ? item.speed : null;
                    }
                }
            }
            return null;
        }

        update(deltaTime) {
            const dt = clampNum(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            this.entities.forEach((ent) => {
                if (!ent) return;
                const prevX = ent.position.x;
                const prevZ = ent.position.z;
                const reportedSpeed = this._syncEntityFromExternalSources(ent);
                const derivedSpeed = Math.hypot(ent.position.x - prevX, ent.position.z - prevZ) / dt;
                ent.update(dt, typeof reportedSpeed === 'number' ? reportedSpeed : derivedSpeed);
            });
        }

        createSoldier(id, spawnPos) {
            const entity = new SoldierRigEntity(id, this.scene, this._materials, this._geometriesBundle, spawnPos);
            this.entities.set(entity.id, entity);
            return entity;
        }

        getSoldier(id) {
            return this.entities.get(id) || null;
        }

        removeSoldier(id) {
            const ent = this.entities.get(id);
            if (ent) {
                ent.dispose();
                this.entities.delete(id);
            }
        }

        getAllSoldiers() {
            return Array.from(this.entities.values());
        }

        clearAll() {
            this.entities.forEach((ent) => ent.dispose());
            this.entities.clear();
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') this._unsubscribers[i]();
            }
            this._unsubscribers = [];
            this.clearAll();
            for (let i = 0; i < this._textures.length; i++) {
                if (this._textures[i] && typeof this._textures[i].dispose === 'function') this._textures[i].dispose();
            }
            this._textures = [];
            if (this._materials) {
                Object.keys(this._materials).forEach((k) => {
                    if (this._materials[k] && typeof this._materials[k].dispose === 'function') this._materials[k].dispose();
                });
                this._materials = null;
            }
            for (let i = 0; i < this._geometries.length; i++) {
                if (this._geometries[i] && typeof this._geometries[i].dispose === 'function') this._geometries[i].dispose();
            }
            this._geometries = [];
            this._geometriesBundle = null;
            this.initialized = false;
        }
    }

    const enemySoldierMeshInstance = new EnemySoldierMesh();
    const moduleExport = {
        EnemySoldierMeshClass: EnemySoldierMesh,
        SoldierRigEntityClass: SoldierRigEntity,
        instance: enemySoldierMeshInstance,
        SOLDIER_SPECS: SOLDIER_SPECS,
        tagHitZone: tagHitZone
    };

    TacticalWarfare.EnemySoldierMesh = enemySoldierMeshInstance;
    TacticalWarfare.registerModule('26_enemy_soldier_mesh', moduleExport);
})(window);

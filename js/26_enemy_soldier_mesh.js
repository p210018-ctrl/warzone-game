/**
 * ============================================================================
 * 26_enemy_soldier_mesh.js
 * 特勤敵軍立體建模（整合 13_fp_hands_anatomy 與 14_weapon_m4_urgi 結構參考）：
 * - 配色與第一人稱手模區隔（深灰/炭黑軍裝、橄欖綠/沙色背心與護具、深色手套）
 * - 實心軀幹 + 完整包覆戰術背心（胸板、背板、肩帶、彈匣袋、腰封）
 * - 雙臂、分節手套手指與 M4A1 風格步槍自然端握於胸前（不折向背後）
 * - 頭盔、雙筒夜視儀與眼部護目鏡層次清楚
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
        headCenterY: 1.62,
        headRadius: 0.16,
        torsoCenterY: 1.16,
        torsoHalfHeight: 0.34,
        palette: Object.freeze({
            uniformMain: 0x22252a,
            uniformDark: 0x17191d,
            balaclava: 0x121316,
            vestOlive: 0x4b543b,
            vestCoyote: 0x7a6544,
            vestCharcoal: 0x25282e,
            webbing: 0x8f7b58,
            helmetOlive: 0x3b432e,
            helmetTrim: 0x1d2024,
            nvgBody: 0x1b1d21,
            nvgLens: 0x185242,
            goggleFrame: 0x282b25,
            goggleLens: 0xd48b1a,
            gloveDark: 0x17181b,
            glovePad: 0x3b352a,
            bootDark: 0x1a1c20,
            bootSole: 0x101113,
            gunMetal: 0x22262d,
            gunSand: 0xb4925a,
            gunDark: 0x141619,
            hitFlash: 0xff9e7d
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

    function createEnemyMaterials(THREE, matBucket, texBucket) {
        const p = SOLDIER_SPECS.palette;

        // 敵軍專屬布料/裝備紋理（與第一人稱手模配色區隔）
        let fabricTex = null;
        if (typeof document !== 'undefined') {
            const c = document.createElement('canvas');
            c.width = 128;
            c.height = 128;
            const ctx = c.getContext('2d');
            if (ctx) {
                let s = 3391;
                const rnd = () => {
                    s = (s * 1664525 + 1013904223) >>> 0;
                    return s / 4294967296;
                };
                const img = ctx.createImageData(128, 128);
                for (let y = 0; y < 128; y++) {
                    for (let x = 0; x < 128; x++) {
                        const weave = ((x % 4 === 0 || y % 4 === 0) ? 10 : -4) + (rnd() - 0.5) * 14;
                        const o = (y * 128 + x) * 4;
                        img.data[o] = clampNum(190 + weave, 120, 240);
                        img.data[o + 1] = clampNum(192 + weave, 120, 240);
                        img.data[o + 2] = clampNum(190 + weave, 120, 240);
                        img.data[o + 3] = 255;
                    }
                }
                ctx.putImageData(img, 0, 0);
                fabricTex = new THREE.CanvasTexture(c);
                if (THREE.SRGBColorSpace) fabricTex.colorSpace = THREE.SRGBColorSpace;
                fabricTex.wrapS = fabricTex.wrapT = THREE.RepeatWrapping;
                fabricTex.repeat.set(3, 3);
                texBucket.push(fabricTex);
            }
        }

        const makeMat = (color, roughness, metalness, useTex) => {
            const mat = new THREE.MeshStandardMaterial({
                color: color,
                map: useTex ? fabricTex : null,
                roughness: roughness,
                metalness: metalness,
                side: THREE.DoubleSide
            });
            matBucket.push(mat);
            return mat;
        };

        const hitFlash = new THREE.MeshBasicMaterial({ color: p.hitFlash });
        matBucket.push(hitFlash);

        return {
            uniformMain: makeMat(p.uniformMain, 0.82, 0.08, true),
            uniformDark: makeMat(p.uniformDark, 0.85, 0.08, true),
            balaclava: makeMat(p.balaclava, 0.90, 0.05, false),
            vestOlive: makeMat(p.vestOlive, 0.72, 0.18, true),
            vestCoyote: makeMat(p.vestCoyote, 0.68, 0.20, true),
            vestCharcoal: makeMat(p.vestCharcoal, 0.70, 0.24, true),
            webbing: makeMat(p.webbing, 0.62, 0.22, false),
            helmetOlive: makeMat(p.helmetOlive, 0.46, 0.38, true),
            helmetTrim: makeMat(p.helmetTrim, 0.38, 0.60, false),
            nvgBody: makeMat(p.nvgBody, 0.34, 0.82, false),
            nvgLens: makeMat(p.nvgLens, 0.12, 0.85, false),
            goggleFrame: makeMat(p.goggleFrame, 0.48, 0.35, false),
            goggleLens: makeMat(p.goggleLens, 0.16, 0.68, false),
            gloveDark: makeMat(p.gloveDark, 0.66, 0.16, true),
            glovePad: makeMat(p.glovePad, 0.56, 0.26, false),
            bootDark: makeMat(p.bootDark, 0.62, 0.20, true),
            bootSole: makeMat(p.bootSole, 0.86, 0.15, false),
            gunMetal: makeMat(p.gunMetal, 0.32, 0.86, false),
            gunSand: makeMat(p.gunSand, 0.38, 0.68, true),
            gunDark: makeMat(p.gunDark, 0.35, 0.82, false),
            hitFlash: hitFlash
        };
    }

    // 封閉實心圓柱／橢圓段（上下都有蓋子，絕不中空）
    function createClosedCapsuleSegGeo(THREE, geoBucket, length, rTopW, rTopT, rBotW, rBotT) {
        const nu = 16;
        const nv = 24;
        const positions = new Float32Array((nu * nv + 2) * 3);
        const uvs = new Float32Array((nu * nv + 2) * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const y = lerpNum(0, -length, t);
            const swell = 1.0 + 0.05 * Math.sin(t * Math.PI);
            const rw = lerpNum(rTopW, rBotW, t) * swell;
            const rt = lerpNum(rTopT, rBotT, t) * swell;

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
        positions[botIdx * 3 + 1] = -length;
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
            torsoGeo: track(createClosedCapsuleSegGeo(THREE, geoBucket, 0.54, 0.21, 0.155, 0.185, 0.140)),
            vestShellGeo: track(createClosedCapsuleSegGeo(THREE, geoBucket, 0.34, 0.228, 0.174, 0.212, 0.162)),
            upperArmGeo: track(createClosedCapsuleSegGeo(THREE, geoBucket, 0.23, 0.058, 0.054, 0.050, 0.046)),
            forearmGeo: track(createClosedCapsuleSegGeo(THREE, geoBucket, 0.22, 0.050, 0.046, 0.040, 0.036)),
            thighGeo: track(createClosedCapsuleSegGeo(THREE, geoBucket, 0.36, 0.086, 0.080, 0.070, 0.066)),
            shinGeo: track(createClosedCapsuleSegGeo(THREE, geoBucket, 0.32, 0.066, 0.062, 0.052, 0.048)),
            fingerGeo: track(new THREE.BoxGeometry(0.011, 0.011, 0.026)),
            jointSphereGeo: track(new THREE.SphereGeometry(0.038, 12, 10)),
            bootSoleGeo: track(new THREE.BoxGeometry(0.118, 0.024, 0.275)),
            bootUpperGeo: track(new THREE.BoxGeometry(0.106, 0.125, 0.235))
        };
    }

    // 借鏡 13_fp_hands_anatomy 的分節手套手掌與手指結構（深色敵軍配色）
    function buildTacticalGloveHand(THREE, parent, g, m, sideSign) {
        const hand = new THREE.Group();
        parent.add(hand);

        const palm = new THREE.Mesh(
            new THREE.BoxGeometry(0.072, 0.026, 0.076),
            m.gloveDark
        );
        palm.position.set(0, 0, -0.036);
        palm.castShadow = true;
        hand.add(palm);

        for (let i = 0; i < 4; i++) {
            const knuckle = new THREE.Mesh(
                new THREE.BoxGeometry(0.014, 0.010, 0.014),
                m.glovePad
            );
            knuckle.position.set((-1.5 + i) * 0.016, 0.012, -0.070);
            hand.add(knuckle);

            const finger = new THREE.Mesh(g.fingerGeo, m.gloveDark);
            finger.position.set((-1.5 + i) * 0.016, -0.004, -0.084);
            finger.rotation.x = 0.68;
            hand.add(finger);
        }

        const thumb = new THREE.Mesh(g.fingerGeo, m.glovePad);
        thumb.position.set(sideSign * 0.036, 0.002, -0.036);
        thumb.rotation.set(0.45, sideSign * -0.5, sideSign * 0.25);
        hand.add(thumb);

        return hand;
    }

    // 借鏡 14_weapon_m4_urgi 的沙色護木、機匣、槍管與彈匣外型
    function buildM4StyleCarbine(THREE, g, m) {
        const gun = new THREE.Group();

        const receiver = new THREE.Mesh(
            new THREE.BoxGeometry(0.044, 0.048, 0.21),
            m.gunMetal
        );
        receiver.position.set(0, 0.012, -0.02);
        receiver.castShadow = true;
        gun.add(receiver);

        const handguard = new THREE.Mesh(
            new THREE.BoxGeometry(0.048, 0.046, 0.30),
            m.gunSand
        );
        handguard.position.set(0, 0.014, -0.27);
        handguard.castShadow = true;
        gun.add(handguard);

        const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.010, 0.012, 0.14, 12).rotateX(Math.PI / 2),
            m.gunDark
        );
        barrel.position.set(0, 0.015, -0.48);
        gun.add(barrel);

        const stock = new THREE.Mesh(
            new THREE.BoxGeometry(0.042, 0.088, 0.19),
            m.gunSand
        );
        stock.position.set(0, -0.008, 0.16);
        gun.add(stock);

        const grip = new THREE.Mesh(
            new THREE.BoxGeometry(0.032, 0.078, 0.040),
            m.gunMetal
        );
        grip.position.set(0, -0.048, 0.025);
        grip.rotation.x = 0.24;
        gun.add(grip);

        const mag = new THREE.Mesh(
            new THREE.BoxGeometry(0.034, 0.125, 0.062),
            m.gunDark
        );
        mag.position.set(0, -0.068, -0.055);
        mag.rotation.x = 0.14;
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
            this._hitFlashTimer = 0;
            this._deathTimer = 0;
            this._flashTargets = [];

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'EnemySoldier_' + this.id;
            this.rootGroup.position.set(this.position.x, this.position.y, this.position.z);
            this.rootGroup.rotation.y = this.yaw;

            this.bodyPivot = new THREE.Group();
            this.rootGroup.add(this.bodyPivot);

            this._buildParts();

            if (this.scene) {
                this.scene.add(this.rootGroup);
            }
        }

        _buildParts() {
            const THREE = global.THREE;
            const m = this.materials;
            const g = this.geometries;

            // --- 1. 實心軀幹與完整戰術背心（絕不中空） ---
            this.torsoMesh = new THREE.Mesh(g.torsoGeo, m.uniformMain);
            this.torsoMesh.position.set(0, 1.40, 0);
            this.torsoMesh.castShadow = true;
            this.torsoMesh.receiveShadow = true;
            this.bodyPivot.add(this.torsoMesh);

            const vestBody = new THREE.Mesh(g.vestShellGeo, m.vestOlive);
            vestBody.position.set(0, 1.36, 0);
            vestBody.castShadow = true;
            vestBody.receiveShadow = true;
            this.bodyPivot.add(vestBody);

            // 前胸防彈板與彈匣袋
            const chestPlate = new THREE.Mesh(
                new THREE.BoxGeometry(0.24, 0.22, 0.045),
                m.vestCoyote
            );
            chestPlate.position.set(0, 1.24, -0.158);
            chestPlate.castShadow = true;
            this.bodyPivot.add(chestPlate);

            for (let i = -1; i <= 1; i++) {
                const pouch = new THREE.Mesh(
                    new THREE.BoxGeometry(0.068, 0.105, 0.042),
                    i === 0 ? m.vestCharcoal : m.vestCoyote
                );
                pouch.position.set(i * 0.078, 1.15, -0.168);
                pouch.castShadow = true;
                this.bodyPivot.add(pouch);
            }

            // 後背板與肩帶
            const backPlate = new THREE.Mesh(
                new THREE.BoxGeometry(0.25, 0.24, 0.045),
                m.vestCharcoal
            );
            backPlate.position.set(0, 1.25, 0.158);
            backPlate.castShadow = true;
            this.bodyPivot.add(backPlate);

            for (const side of [-1, 1]) {
                const strap = new THREE.Mesh(
                    new THREE.BoxGeometry(0.064, 0.022, 0.33),
                    m.vestCoyote
                );
                strap.position.set(side * 0.105, 1.375, 0);
                this.bodyPivot.add(strap);
            }

            // 腰封腰帶
            const waistBelt = new THREE.Mesh(
                new THREE.BoxGeometry(0.39, 0.055, 0.30),
                m.vestCharcoal
            );
            waistBelt.position.set(0, 0.88, 0);
            this.bodyPivot.add(waistBelt);

            // --- 2. 頭部、頭盔、雙筒夜視儀與外露戰術護目鏡 ---
            this.headGroup = new THREE.Group();
            this.headGroup.position.set(0, SOLDIER_SPECS.headCenterY, 0);
            this.bodyPivot.add(this.headGroup);

            const neck = new THREE.Mesh(
                new THREE.CylinderGeometry(0.068, 0.086, 0.10, 14),
                m.balaclava
            );
            neck.position.set(0, -0.15, 0);
            this.headGroup.add(neck);

            this.headMesh = new THREE.Mesh(
                new THREE.SphereGeometry(0.122, 20, 16),
                m.balaclava
            );
            this.headMesh.scale.set(0.94, 1.06, 1.02);
            this.headMesh.castShadow = true;
            this.headGroup.add(this.headMesh);

            // 戰術護目鏡（外露在眼眶前方）
            const goggleFrame = new THREE.Mesh(
                new THREE.BoxGeometry(0.185, 0.044, 0.045),
                m.goggleFrame
            );
            goggleFrame.position.set(0, 0.015, -0.112);
            this.headGroup.add(goggleFrame);

            const goggleLens = new THREE.Mesh(
                new THREE.BoxGeometry(0.165, 0.028, 0.012),
                m.goggleLens
            );
            goggleLens.position.set(0, 0.015, -0.132);
            this.headGroup.add(goggleLens);

            // 頭盔（位於額頭與頭頂）
            const helmet = new THREE.Mesh(
                new THREE.SphereGeometry(0.138, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
                m.helmetOlive
            );
            helmet.scale.set(1.0, 1.02, 1.08);
            helmet.position.set(0, 0.036, 0.004);
            helmet.castShadow = true;
            this.headGroup.add(helmet);

            const helmetRim = new THREE.Mesh(
                new THREE.TorusGeometry(0.134, 0.007, 8, 22).rotateX(Math.PI / 2),
                m.helmetTrim
            );
            helmetRim.scale.set(1.0, 1.08, 1.0);
            helmetRim.position.set(0, 0.034, 0.004);
            this.headGroup.add(helmetRim);

            // 雙筒夜視儀
            this.nvgPivot = new THREE.Group();
            this.nvgPivot.position.set(0, 0.088, -0.138);
            this.nvgPivot.rotation.x = -0.55;
            this.headGroup.add(this.nvgPivot);

            for (const side of [-1, 1]) {
                const tube = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.018, 0.020, 0.065, 12).rotateX(Math.PI / 2),
                    m.nvgBody
                );
                tube.position.set(side * 0.028, 0, -0.032);
                this.nvgPivot.add(tube);

                const lens = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.014, 0.014, 0.008, 12).rotateX(Math.PI / 2),
                    m.nvgLens
                );
                lens.position.set(side * 0.028, 0, -0.066);
                this.nvgPivot.add(lens);
            }

            // --- 3. 雙臂與 M4 步槍自然端握在胸前（不折向背後） ---
            this.weaponGroup = buildM4StyleCarbine(THREE, g, m);
            this.weaponGroup.position.set(0.04, 1.21, -0.24);
            this.weaponGroup.rotation.set(0.04, -0.12, 0.04);
            this.bodyPivot.add(this.weaponGroup);

            // 右臂：從右肩往前屈肘握住護木/機匣前方，自然端槍
            this.rightArmPivot = new THREE.Group();
            this.rightArmPivot.position.set(0.22, 1.34, 0);
            this.bodyPivot.add(this.rightArmPivot);

            const rUpper = new THREE.Mesh(g.upperArmGeo, m.uniformDark);
            rUpper.rotation.set(-0.72, -0.10, -0.12);
            rUpper.castShadow = true;
            this.rightArmPivot.add(rUpper);

            const rElbow = new THREE.Mesh(g.jointSphereGeo, m.vestCoyote);
            rElbow.position.set(0.02, -0.16, -0.16);
            this.rightArmPivot.add(rElbow);

            const rForearm = new THREE.Mesh(g.forearmGeo, m.uniformDark);
            rForearm.position.set(0.02, -0.16, -0.16);
            rForearm.rotation.set(-1.35, -0.18, 0);
            rForearm.castShadow = true;
            this.rightArmPivot.add(rForearm);

            const rHand = buildTacticalGloveHand(THREE, this.rightArmPivot, g, m, 1);
            rHand.position.set(0.0, -0.20, -0.35);
            rHand.rotation.set(-0.15, -0.10, 0);
            this.rightArmPivot.add(rHand);

            // 左臂：從左肩往前伸出扶住槍身前段
            this.leftArmPivot = new THREE.Group();
            this.leftArmPivot.position.set(-0.22, 1.34, 0);
            this.bodyPivot.add(this.leftArmPivot);

            const lUpper = new THREE.Mesh(g.upperArmGeo, m.uniformDark);
            lUpper.rotation.set(-0.76, 0.14, 0.12);
            lUpper.castShadow = true;
            this.leftArmPivot.add(lUpper);

            const lElbow = new THREE.Mesh(g.jointSphereGeo, m.vestCoyote);
            lElbow.position.set(-0.02, -0.17, -0.16);
            this.leftArmPivot.add(lElbow);

            const lForearm = new THREE.Mesh(g.forearmGeo, m.uniformDark);
            lForearm.position.set(-0.02, -0.17, -0.16);
            lForearm.rotation.set(-1.38, 0.24, 0);
            lForearm.castShadow = true;
            this.leftArmPivot.add(lForearm);

            const lHand = buildTacticalGloveHand(THREE, this.leftArmPivot, g, m, -1);
            lHand.position.set(0.14, -0.20, -0.36);
            lHand.rotation.set(-0.15, 0.12, 0);
            this.leftArmPivot.add(lHand);

            // --- 4. 雙腿、護膝與作戰靴 ---
            this.leftLegPivot = new THREE.Group();
            this.leftLegPivot.position.set(-0.105, 0.86, 0);
            this.bodyPivot.add(this.leftLegPivot);

            const lThigh = new THREE.Mesh(g.thighGeo, m.uniformMain);
            lThigh.castShadow = true;
            this.leftLegPivot.add(lThigh);

            const lKnee = new THREE.Mesh(
                new THREE.BoxGeometry(0.105, 0.095, 0.045),
                m.vestCoyote
            );
            lKnee.position.set(0, -0.355, -0.062);
            this.leftLegPivot.add(lKnee);

            const lShin = new THREE.Mesh(g.shinGeo, m.uniformMain);
            lShin.position.set(0, -0.36, 0);
            lShin.castShadow = true;
            this.leftLegPivot.add(lShin);

            const lBootSole = new THREE.Mesh(g.bootSoleGeo, m.bootSole);
            lBootSole.position.set(0, -0.71, -0.025);
            this.leftLegPivot.add(lBootSole);

            const lBootUpper = new THREE.Mesh(g.bootUpperGeo, m.bootDark);
            lBootUpper.position.set(0, -0.64, -0.015);
            this.leftLegPivot.add(lBootUpper);

            this.rightLegPivot = new THREE.Group();
            this.rightLegPivot.position.set(0.105, 0.86, 0);
            this.bodyPivot.add(this.rightLegPivot);

            const rThigh = new THREE.Mesh(g.thighGeo, m.uniformMain);
            rThigh.castShadow = true;
            this.rightLegPivot.add(rThigh);

            const rKnee = new THREE.Mesh(
                new THREE.BoxGeometry(0.105, 0.095, 0.045),
                m.vestCoyote
            );
            rKnee.position.set(0, -0.355, -0.062);
            this.rightLegPivot.add(rKnee);

            const rShin = new THREE.Mesh(g.shinGeo, m.uniformMain);
            rShin.position.set(0, -0.36, 0);
            rShin.castShadow = true;
            this.rightLegPivot.add(rShin);

            const rBootSole = new THREE.Mesh(g.bootSoleGeo, m.bootSole);
            rBootSole.position.set(0, -0.71, -0.025);
            this.rightLegPivot.add(rBootSole);

            const rBootUpper = new THREE.Mesh(g.bootUpperGeo, m.bootDark);
            rBootUpper.position.set(0, -0.64, -0.015);
            this.rightLegPivot.add(rBootUpper);

            this._flashTargets = [
                { mesh: this.torsoMesh, origMat: m.uniformMain },
                { mesh: vestBody, origMat: m.vestOlive },
                { mesh: this.headMesh, origMat: m.balaclava },
                { mesh: helmet, origMat: m.helmetOlive },
                { mesh: lThigh, origMat: m.uniformMain },
                { mesh: rThigh, origMat: m.uniformMain }
            ];
        }

        triggerHitFlash() {
            this._hitFlashTimer = 0.09;
            if (!this.materials || !this.materials.hitFlash) return;
            for (let i = 0; i < this._flashTargets.length; i++) {
                const item = this._flashTargets[i];
                if (item && item.mesh) {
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
                this.bodyPivot.rotation.x = -Math.min(Math.PI * 0.5, this._deathTimer * 6.5);
                if (this._deathTimer > 1.4) {
                    this.rootGroup.visible = false;
                }
                return;
            }

            this.rootGroup.visible = true;
            this.rootGroup.position.set(this.position.x, this.position.y, this.position.z);
            this.rootGroup.rotation.y = this.yaw;

            const targetY = this.isCrouching ? -0.26 : 0;
            this.bodyPivot.position.y = lerpNum(this.bodyPivot.position.y, targetY, 1 - Math.exp(-12 * dt));
            this.bodyPivot.rotation.x = 0;

            const peekTarget = this.isPeeking ? 1.0 : 0.0;
            this._peekBlend = lerpNum(this._peekBlend, peekTarget, 1 - Math.exp(-14 * dt));
            const pDir = this.peekSide >= 0 ? 1 : -1;
            this.bodyPivot.position.x = pDir * 0.10 * this._peekBlend;
            this.bodyPivot.rotation.z = -pDir * 0.14 * this._peekBlend;

            const nvgTarget = this.nvgDeployed ? 1.0 : 0.0;
            this._nvgBlend = lerpNum(this._nvgBlend, nvgTarget, 1 - Math.exp(-12 * dt));
            if (this.nvgPivot) {
                this.nvgPivot.rotation.x = lerpNum(-0.55, 0.05, this._nvgBlend);
            }

            const spd = typeof moveSpeed === 'number' ? moveSpeed : 0;
            if (spd > 0.25) {
                this._walkPhase += (5.2 + spd * 1.2) * dt;
                const swing = Math.sin(this._walkPhase) * clampNum(spd * 0.08, 0.05, 0.25);
                this.leftLegPivot.rotation.x = swing;
                this.rightLegPivot.rotation.x = -swing;
            } else {
                const rest = Math.exp(-10 * dt);
                this.leftLegPivot.rotation.x *= rest;
                this.rightLegPivot.rotation.x *= rest;
            }
        }

        getHitVolumes() {
            const crouchOffset = this.isCrouching ? -0.26 : 0;
            const peekX = this.position.x + (this.peekSide >= 0 ? 1 : -1) * 0.10 * this._peekBlend;
            return {
                id: this.id,
                alive: this.alive,
                radius: SOLDIER_SPECS.radius,
                position: { x: this.position.x, y: this.position.y, z: this.position.z },
                head: {
                    x: peekX,
                    y: this.position.y + SOLDIER_SPECS.headCenterY + crouchOffset,
                    z: this.position.z,
                    radius: SOLDIER_SPECS.headRadius
                },
                torso: {
                    minY: this.position.y + 0.15,
                    maxY: this.position.y + 1.46 + crouchOffset,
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
            this._geometries = null;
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
            this._geometries = createEnemyGeometries(THREE, []);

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
            const entity = new SoldierRigEntity(id, this.scene, this._materials, this._geometries, spawnPos);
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
            if (this._geometries) {
                Object.keys(this._geometries).forEach((k) => {
                    if (this._geometries[k] && typeof this._geometries[k].dispose === 'function') this._geometries[k].dispose();
                });
                this._geometries = null;
            }
            this.initialized = false;
        }
    }

    const enemySoldierMeshInstance = new EnemySoldierMesh();
    const moduleExport = {
        EnemySoldierMeshClass: EnemySoldierMesh,
        SoldierRigEntityClass: SoldierRigEntity,
        instance: enemySoldierMeshInstance,
        SOLDIER_SPECS: SOLDIER_SPECS
    };

    TacticalWarfare.EnemySoldierMesh = enemySoldierMeshInstance;
    TacticalWarfare.registerModule('26_enemy_soldier_mesh', moduleExport);
})(window);

/**
 * ============================================================================
 * 26_enemy_soldier_mesh.js
 * 敵軍特勤士兵寫實化多層級 3D 模型、命中節點與肢體步態動畫系統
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
        radius: 0.42,
        totalHeight: 1.82,
        headCenterY: 1.56,
        headRadius: 0.17,
        torsoCenterY: 1.12,
        torsoHalfHeight: 0.34,
        palette: Object.freeze({
            armor: 0x1c2026,       // 攜行背心深炭黑
            uniform: 0x2b313a,     // 戰術作戰服深鐵灰
            balaclava: 0x14171c,   // 頭套深黑
            helmet: 0x181b20,      // 頭盔深黑
            visor: 0x1e293b,       // 護目鏡燻黑鏡面
            opticDot: 0xff3b30,    // 紅點微光
            limb: 0x252b34,        // 四肢作戰服
            pouch: 0x171a1f,       // 戰術裝備與靴子
            rifle: 0x121519,       // 步槍槍身
            hitFlash: 0xff9e7d
        })
    });

    function clamp(val, minVal, maxVal) {
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function createFabricBumpTexture(THREE, repeatX, repeatY, seed) {
        if (typeof document === 'undefined') return null;
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 128;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const img = ctx.createImageData(128, 128);
        let s = (seed || 1337) >>> 0;
        const nextRand = () => {
            s = (1664525 * s + 1013904223) >>> 0;
            return s / 4294967296;
        };

        for (let y = 0; y < 128; y = y + 1) {
            for (let x = 0; x < 128; x = x + 1) {
                const idx = (y * 128 + x) * 4;
                const weave = (((x + y) % 2) === 0 ? 14 : -14);
                const grain = (nextRand() - 0.5) * 36;
                const v = clamp(Math.round(128 + weave + grain), 0, 255);
                img.data[idx] = v;
                img.data[idx + 1] = v;
                img.data[idx + 2] = v;
                img.data[idx + 3] = 255;
            }
        }
        ctx.putImageData(img, 0, 0);

        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX || 3, repeatY || 3);
        tex.needsUpdate = true;
        return tex;
    }

    function createCapsuleLimb(THREE, radius, length, material) {
        if (typeof THREE.CapsuleGeometry === 'function') {
            return new THREE.Mesh(new THREE.CapsuleGeometry(radius, Math.max(0.02, length - radius * 2), 8, 14), material);
        }
        const group = new THREE.Group();
        const cylLen = Math.max(0.02, length - radius * 2);
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, cylLen, 14), material);
        const capGeo = new THREE.SphereGeometry(radius, 14, 10);
        const topCap = new THREE.Mesh(capGeo, material);
        topCap.position.y = cylLen * 0.5;
        const botCap = new THREE.Mesh(capGeo, material);
        botCap.position.y = -cylLen * 0.5;
        group.add(cyl, topCap, botCap);
        return group;
    }

    function createTorsoLatheGeometry(THREE) {
        if (typeof THREE.LatheGeometry !== 'function') {
            return new THREE.CylinderGeometry(0.22, 0.17, 0.62, 16);
        }
        const pts = [
            new THREE.Vector2(0.004, -0.31),
            new THREE.Vector2(0.165, -0.30),
            new THREE.Vector2(0.185, -0.18),
            new THREE.Vector2(0.165, -0.04),
            new THREE.Vector2(0.205, 0.12),
            new THREE.Vector2(0.225, 0.24),
            new THREE.Vector2(0.145, 0.30),
            new THREE.Vector2(0.004, 0.31)
        ];
        const geo = new THREE.LatheGeometry(pts, 22);
        geo.scale(1.08, 1.0, 0.72);
        return geo;
    }

    function createVestPlateGeometry(THREE, isFront) {
        if (typeof THREE.LatheGeometry !== 'function') {
            return new THREE.CylinderGeometry(0.21, 0.18, 0.44, 16);
        }
        const pts = [
            new THREE.Vector2(0.004, -0.22),
            new THREE.Vector2(0.185, -0.21),
            new THREE.Vector2(0.205, -0.05),
            new THREE.Vector2(0.232, 0.14),
            new THREE.Vector2(0.195, 0.21),
            new THREE.Vector2(0.004, 0.22)
        ];
        const geo = new THREE.LatheGeometry(
            pts,
            18,
            isFront ? Math.PI * 0.62 : -Math.PI * 0.38,
            Math.PI * 0.76
        );
        geo.scale(1.12, 1.0, 0.76);
        return geo;
    }

    class SoldierRigEntity {
        constructor(id, scene, materials, spawnPos) {
            const THREE = global.THREE;
            this.id = id || ('enemy_' + Math.random().toString(36).slice(2, 8));
            this.scene = scene;
            this.materials = materials;

            this.position = {
                x: spawnPos && typeof spawnPos.x === 'number' ? spawnPos.x : 0,
                y: spawnPos && typeof spawnPos.y === 'number' ? spawnPos.y : 0,
                z: spawnPos && typeof spawnPos.z === 'number' ? spawnPos.z : -18
            };
            this.yaw = spawnPos && typeof spawnPos.yaw === 'number' ? spawnPos.yaw : 0;

            this.alive = true;
            this.isCrouching = false;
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

            // --- 1. 軀幹、戰術攜行背心與腰帶 ---
            const torsoGeo = createTorsoLatheGeometry(THREE);
            this.torsoMesh = new THREE.Mesh(torsoGeo, m.uniform);
            this.torsoMesh.position.set(0, 1.13, 0);
            this.torsoMesh.castShadow = true;
            this.torsoMesh.receiveShadow = true;
            this.bodyPivot.add(this.torsoMesh);

            // 頸部與立領
            const neckMesh = new THREE.Mesh(
                new THREE.CylinderGeometry(0.072, 0.088, 0.11, 14),
                m.balaclava
            );
            neckMesh.position.set(0, 1.44, -0.01);
            neckMesh.castShadow = true;
            this.bodyPivot.add(neckMesh);

            const collarMesh = new THREE.Mesh(
                new THREE.CylinderGeometry(0.098, 0.112, 0.065, 16, 1, true),
                m.uniform
            );
            collarMesh.position.set(0, 1.425, -0.01);
            this.bodyPivot.add(collarMesh);

            // 圓弧攜行背心前後護板
            const frontPlate = new THREE.Mesh(createVestPlateGeometry(THREE, true), m.armor);
            frontPlate.position.set(0, 1.19, -0.015);
            frontPlate.castShadow = true;
            this.bodyPivot.add(frontPlate);

            const backPlate = new THREE.Mesh(createVestPlateGeometry(THREE, false), m.armor);
            backPlate.position.set(0, 1.19, 0.015);
            backPlate.castShadow = true;
            this.bodyPivot.add(backPlate);

            // 肩部快拆肩帶與護墊
            for (const side of [-1, 1]) {
                const strap = createCapsuleLimb(THREE, 0.026, 0.20, m.pouch);
                strap.position.set(side * 0.115, 1.38, 0);
                strap.rotation.x = Math.PI * 0.5;
                strap.rotation.z = side * 0.24;
                this.bodyPivot.add(strap);

                const shoulderCap = new THREE.Mesh(
                    new THREE.SphereGeometry(0.088, 14, 12),
                    m.limb
                );
                shoulderCap.scale.set(1.05, 0.92, 1.0);
                shoulderCap.position.set(side * 0.245, 1.34, 0);
                shoulderCap.castShadow = true;
                this.bodyPivot.add(shoulderCap);
            }

            // 前胸彈匣袋（微弧排列）
            for (let i = -1; i <= 1; i = i + 1) {
                const pouch = createCapsuleLimb(THREE, 0.028, 0.125, m.pouch);
                pouch.scale.set(1.15, 1.0, 0.65);
                pouch.position.set(i * 0.072, 1.14, -0.155);
                pouch.rotation.z = -i * 0.05;
                this.bodyPivot.add(pouch);
            }

            // 戰術腰帶與側掛包
            const beltGeo = new THREE.CylinderGeometry(0.182, 0.175, 0.075, 20);
            beltGeo.scale(1.12, 1.0, 0.76);
            const beltMesh = new THREE.Mesh(beltGeo, m.pouch);
            beltMesh.position.set(0, 0.85, 0);
            beltMesh.castShadow = true;
            this.bodyPivot.add(beltMesh);

            const sideUtility = createCapsuleLimb(THREE, 0.036, 0.11, m.pouch);
            sideUtility.position.set(-0.215, 0.83, 0.02);
            sideUtility.rotation.x = Math.PI * 0.5;
            this.bodyPivot.add(sideUtility);

            // --- 2. 頭部、巴拉克拉瓦頭套、特勤頭盔與護目鏡 ---
            this.headGroup = new THREE.Group();
            this.headGroup.position.set(0, SOLDIER_SPECS.headCenterY, 0);
            this.bodyPivot.add(this.headGroup);

            // 真實頭型輪廓（微拉長顱部與下顎）
            const headGeo = new THREE.SphereGeometry(0.126, 22, 18);
            headGeo.scale(0.92, 1.14, 1.08);
            this.headMesh = new THREE.Mesh(headGeo, m.balaclava);
            this.headMesh.position.set(0, -0.005, 0.005);
            this.headMesh.castShadow = true;
            this.headGroup.add(this.headMesh);

            // 下顎線條
            const jawGeo = new THREE.SphereGeometry(0.098, 16, 14);
            jawGeo.scale(0.95, 0.82, 1.05);
            const jawMesh = new THREE.Mesh(jawGeo, m.balaclava);
            jawMesh.position.set(0, -0.075, -0.015);
            this.headGroup.add(jawMesh);

            // 特勤頭盔殼體
            const helmetGeo = new THREE.SphereGeometry(0.142, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.64);
            helmetGeo.scale(0.96, 1.05, 1.12);
            const helmetShell = new THREE.Mesh(helmetGeo, m.helmet);
            helmetShell.position.set(0, 0.022, 0.012);
            helmetShell.castShadow = true;
            this.headGroup.add(helmetShell);

            // 頭盔前額夜視儀基座
            const nvgMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.056, 0.046, 0.028),
                m.armor
            );
            nvgMount.position.set(0, 0.068, -0.142);
            nvgMount.rotation.x = -0.18;
            this.headGroup.add(nvgMount);

            // 側邊耳罩與導軌
            for (const side of [-1, 1]) {
                const earPad = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.044, 0.044, 0.026, 16).rotateZ(Math.PI / 2),
                    m.armor
                );
                earPad.position.set(side * 0.126, -0.012, 0.012);
                this.headGroup.add(earPad);

                const rail = new THREE.Mesh(
                    new THREE.BoxGeometry(0.015, 0.022, 0.115),
                    m.pouch
                );
                rail.position.set(side * 0.136, 0.035, 0.005);
                this.headGroup.add(rail);
            }

            // 戰術護目鏡框與鏡片
            const goggleFrame = new THREE.Mesh(
                new THREE.BoxGeometry(0.205, 0.048, 0.026),
                m.pouch
            );
            goggleFrame.position.set(0, 0.012, -0.124);
            this.headGroup.add(goggleFrame);

            const goggleLens = new THREE.Mesh(
                new THREE.BoxGeometry(0.184, 0.034, 0.01),
                m.visor
            );
            goggleLens.position.set(0, 0.012, -0.138);
            this.headGroup.add(goggleLens);

            const indicatorLed = new THREE.Mesh(
                new THREE.SphereGeometry(0.009, 8, 8),
                m.opticDot
            );
            indicatorLed.position.set(0.142, 0.04, -0.045);
            this.headGroup.add(indicatorLed);

            // --- 3. 左臂、右臂、手套與步槍 ---
            // 左臂（前伸扶托護木）
            this.leftArmPivot = new THREE.Group();
            this.leftArmPivot.position.set(-0.255, 1.32, 0);

            const lUpperArm = createCapsuleLimb(THREE, 0.056, 0.28, m.limb);
            lUpperArm.position.set(0, -0.12, -0.03);
            lUpperArm.rotation.x = -0.62;
            lUpperArm.castShadow = true;
            this.leftArmPivot.add(lUpperArm);

            const lElbowPad = new THREE.Mesh(
                new THREE.SphereGeometry(0.058, 12, 10),
                m.armor
            );
            lElbowPad.position.set(0.015, -0.22, -0.13);
            this.leftArmPivot.add(lElbowPad);

            const lForearm = createCapsuleLimb(THREE, 0.048, 0.25, m.limb);
            lForearm.position.set(0.045, -0.26, -0.24);
            lForearm.rotation.x = -1.16;
            lForearm.rotation.y = 0.24;
            lForearm.castShadow = true;
            this.leftArmPivot.add(lForearm);

            const lHand = new THREE.Mesh(
                new THREE.SphereGeometry(0.046, 12, 10),
                m.pouch
            );
            lHand.scale.set(0.95, 0.72, 1.25);
            lHand.position.set(0.068, -0.30, -0.35);
            this.leftArmPivot.add(lHand);

            this.bodyPivot.add(this.leftArmPivot);

            // 右臂 + 步槍
            this.rightArmPivot = new THREE.Group();
            this.rightArmPivot.position.set(0.255, 1.32, 0);

            const rUpperArm = createCapsuleLimb(THREE, 0.056, 0.28, m.limb);
            rUpperArm.position.set(0, -0.12, 0.01);
            rUpperArm.rotation.x = -0.46;
            rUpperArm.castShadow = true;
            this.rightArmPivot.add(rUpperArm);

            const rElbowPad = new THREE.Mesh(
                new THREE.SphereGeometry(0.058, 12, 10),
                m.armor
            );
            rElbowPad.position.set(0, -0.22, -0.06);
            this.rightArmPivot.add(rElbowPad);

            const rForearm = createCapsuleLimb(THREE, 0.048, 0.25, m.limb);
            rForearm.position.set(-0.02, -0.27, -0.18);
            rForearm.rotation.x = -1.08;
            rForearm.rotation.y = -0.18;
            rForearm.castShadow = true;
            this.rightArmPivot.add(rForearm);

            const rHand = new THREE.Mesh(
                new THREE.SphereGeometry(0.046, 12, 10),
                m.pouch
            );
            rHand.scale.set(0.95, 0.72, 1.25);
            rHand.position.set(-0.042, -0.30, -0.28);
            this.rightArmPivot.add(rHand);

            // 步槍細節組件
            const rifleGroup = new THREE.Group();
            rifleGroup.position.set(-0.055, -0.30, -0.31);
            rifleGroup.rotation.y = 0.08;

            const receiver = new THREE.Mesh(
                new THREE.BoxGeometry(0.046, 0.068, 0.25),
                m.rifle
            );
            receiver.castShadow = true;
            rifleGroup.add(receiver);

            const handguard = createCapsuleLimb(THREE, 0.026, 0.27, m.armor);
            handguard.rotation.x = Math.PI * 0.5;
            handguard.position.set(0, 0.005, -0.24);
            handguard.castShadow = true;
            rifleGroup.add(handguard);

            const barrel = new THREE.Mesh(
                new THREE.CylinderGeometry(0.01, 0.013, 0.21, 12).rotateX(Math.PI / 2),
                m.rifle
            );
            barrel.position.set(0, 0.008, -0.45);
            rifleGroup.add(barrel);

            const opticSight = new THREE.Mesh(
                new THREE.BoxGeometry(0.036, 0.032, 0.08),
                m.pouch
            );
            opticSight.position.set(0, 0.048, -0.02);
            rifleGroup.add(opticSight);

            const stockMesh = new THREE.Mesh(
                new THREE.BoxGeometry(0.042, 0.09, 0.18),
                m.armor
            );
            stockMesh.position.set(0, -0.012, 0.20);
            rifleGroup.add(stockMesh);

            const magMesh = new THREE.Mesh(
                new THREE.BoxGeometry(0.032, 0.135, 0.058),
                m.pouch
            );
            magMesh.position.set(0, -0.09, -0.05);
            magMesh.rotation.x = 0.2;
            rifleGroup.add(magMesh);

            this.rightArmPivot.add(rifleGroup);
            this.bodyPivot.add(this.rightArmPivot);

            // --- 4. 左右腿、護膝與作戰靴 ---
            this.leftLegPivot = new THREE.Group();
            this.leftLegPivot.position.set(-0.115, 0.82, 0);

            const lThigh = createCapsuleLimb(THREE, 0.074, 0.40, m.uniform);
            lThigh.position.set(0, -0.19, 0);
            lThigh.castShadow = true;
            this.leftLegPivot.add(lThigh);

            const lKnee = new THREE.Mesh(
                new THREE.SphereGeometry(0.068, 12, 10),
                m.armor
            );
            lKnee.scale.set(0.95, 0.85, 0.72);
            lKnee.position.set(0, -0.38, -0.055);
            this.leftLegPivot.add(lKnee);

            const lShin = createCapsuleLimb(THREE, 0.058, 0.35, m.uniform);
            lShin.position.set(0, -0.55, 0);
            lShin.castShadow = true;
            this.leftLegPivot.add(lShin);

            const lBoot = createCapsuleLimb(THREE, 0.055, 0.22, m.pouch);
            lBoot.rotation.x = Math.PI * 0.5;
            lBoot.scale.set(1.0, 1.0, 0.78);
            lBoot.position.set(0, -0.765, -0.045);
            lBoot.castShadow = true;
            this.leftLegPivot.add(lBoot);

            this.bodyPivot.add(this.leftLegPivot);

            this.rightLegPivot = new THREE.Group();
            this.rightLegPivot.position.set(0.115, 0.82, 0);

            const rThigh = createCapsuleLimb(THREE, 0.074, 0.40, m.uniform);
            rThigh.position.set(0, -0.19, 0);
            rThigh.castShadow = true;
            this.rightLegPivot.add(rThigh);

            const rKnee = new THREE.Mesh(
                new THREE.SphereGeometry(0.068, 12, 10),
                m.armor
            );
            rKnee.scale.set(0.95, 0.85, 0.72);
            rKnee.position.set(0, -0.38, -0.055);
            this.rightLegPivot.add(rKnee);

            const rShin = createCapsuleLimb(THREE, 0.058, 0.35, m.uniform);
            rShin.position.set(0, -0.55, 0);
            rShin.castShadow = true;
            this.rightLegPivot.add(rShin);

            const rBoot = createCapsuleLimb(THREE, 0.055, 0.22, m.pouch);
            rBoot.rotation.x = Math.PI * 0.5;
            rBoot.scale.set(1.0, 1.0, 0.78);
            rBoot.position.set(0, -0.765, -0.045);
            rBoot.castShadow = true;
            this.rightLegPivot.add(rBoot);

            this.bodyPivot.add(this.rightLegPivot);

            this._flashTargets = [
                { mesh: this.torsoMesh, origMat: m.uniform },
                { mesh: frontPlate, origMat: m.armor },
                { mesh: backPlate, origMat: m.armor },
                { mesh: this.headMesh, origMat: m.balaclava },
                { mesh: helmetShell, origMat: m.helmet }
            ];
        }

        triggerHitFlash() {
            this._hitFlashTimer = 0.09;
            if (!this.materials || !this.materials.hitFlash) return;
            for (let i = 0; i < this._flashTargets.length; i = i + 1) {
                const item = this._flashTargets[i];
                if (item && item.mesh) {
                    item.mesh.material = this.materials.hitFlash;
                }
            }
        }

        _restoreFlashMaterials() {
            for (let i = 0; i < this._flashTargets.length; i = i + 1) {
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

        setPose(x, y, z, yaw, isCrouching) {
            this.position.x = x;
            this.position.y = y;
            this.position.z = z;
            if (typeof yaw === 'number') {
                this.yaw = yaw;
            }
            if (typeof isCrouching === 'boolean') {
                this.isCrouching = isCrouching;
            }
        }

        update(deltaTime, moveSpeed) {
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);

            if (this._hitFlashTimer > 0) {
                this._hitFlashTimer = Math.max(0, this._hitFlashTimer - dt);
                if (this._hitFlashTimer <= 0) {
                    this._restoreFlashMaterials();
                }
            }

            if (!this.alive) {
                this._deathTimer += dt;
                const fallAngle = Math.min(Math.PI * 0.5, this._deathTimer * 6.5);
                this.bodyPivot.rotation.x = -fallAngle;
                if (this._deathTimer > 1.4) {
                    this.rootGroup.visible = false;
                }
                return;
            }

            this.rootGroup.visible = true;
            this.rootGroup.position.set(this.position.x, this.position.y, this.position.z);
            this.rootGroup.rotation.y = this.yaw;

            const targetBodyY = this.isCrouching ? -0.35 : 0;
            this.bodyPivot.position.y = lerp(this.bodyPivot.position.y, targetBodyY, 1 - Math.exp(-12 * dt));
            this.bodyPivot.rotation.x = 0;

            const spd = typeof moveSpeed === 'number' ? moveSpeed : 0;
            if (spd > 0.25) {
                this._walkPhase += (5.5 + spd * 1.4) * dt;
                const swing = Math.sin(this._walkPhase) * clamp(spd * 0.12, 0.08, 0.55);
                this.leftLegPivot.rotation.x = swing;
                this.rightLegPivot.rotation.x = -swing;
                this.leftArmPivot.rotation.x = -swing * 0.55;
            } else {
                const rest = Math.exp(-10 * dt);
                this.leftLegPivot.rotation.x *= rest;
                this.rightLegPivot.rotation.x *= rest;
                this.leftArmPivot.rotation.x *= rest;
            }
        }

        getHitVolumes() {
            const crouchOffset = this.isCrouching ? -0.35 : 0;
            return {
                id: this.id,
                alive: this.alive,
                radius: SOLDIER_SPECS.radius,
                position: { x: this.position.x, y: this.position.y, z: this.position.z },
                head: {
                    x: this.position.x,
                    y: this.position.y + SOLDIER_SPECS.headCenterY + crouchOffset,
                    z: this.position.z,
                    radius: SOLDIER_SPECS.headRadius
                },
                torso: {
                    minY: this.position.y + 0.15,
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

            const fabricBump = createFabricBumpTexture(THREE, 4, 4, 2026);
            const armorBump = createFabricBumpTexture(THREE, 3, 3, 7788);
            this._textures = [fabricBump, armorBump].filter(Boolean);

            const p = SOLDIER_SPECS.palette;
            this._materials = {
                armor: new THREE.MeshStandardMaterial({
                    color: p.armor,
                    roughness: 0.56,
                    metalness: 0.38,
                    bumpMap: armorBump,
                    bumpScale: 0.008
                }),
                uniform: new THREE.MeshStandardMaterial({
                    color: p.uniform,
                    roughness: 0.82,
                    metalness: 0.08,
                    bumpMap: fabricBump,
                    bumpScale: 0.012
                }),
                balaclava: new THREE.MeshStandardMaterial({
                    color: p.balaclava,
                    roughness: 0.88,
                    metalness: 0.05,
                    bumpMap: fabricBump,
                    bumpScale: 0.01
                }),
                helmet: new THREE.MeshStandardMaterial({
                    color: p.helmet,
                    roughness: 0.42,
                    metalness: 0.55,
                    bumpMap: armorBump,
                    bumpScale: 0.005
                }),
                visor: new THREE.MeshPhysicalMaterial({
                    color: p.visor,
                    roughness: 0.12,
                    metalness: 0.82,
                    clearcoat: 0.9,
                    clearcoatRoughness: 0.08
                }),
                opticDot: new THREE.MeshBasicMaterial({ color: p.opticDot }),
                limb: new THREE.MeshStandardMaterial({
                    color: p.limb,
                    roughness: 0.78,
                    metalness: 0.1,
                    bumpMap: fabricBump,
                    bumpScale: 0.012
                }),
                pouch: new THREE.MeshStandardMaterial({
                    color: p.pouch,
                    roughness: 0.68,
                    metalness: 0.22,
                    bumpMap: armorBump,
                    bumpScale: 0.008
                }),
                rifle: new THREE.MeshStandardMaterial({
                    color: p.rifle,
                    roughness: 0.34,
                    metalness: 0.84
                }),
                hitFlash: new THREE.MeshBasicMaterial({ color: p.hitFlash })
            };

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
                        if (ent && ent.alive) {
                            ent.triggerHitFlash();
                        }
                    })
                );
            }

            if (Events.ENEMY_KILL) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_KILL, (payload) => {
                        const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!id) return;
                        const ent = this.entities.get(id);
                        if (ent) {
                            ent.markDead();
                        }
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
            const loco = TacticalWarfare.EnemyWarzoneLocomotion;
            const ai = TacticalWarfare.EnemyTacticalAI;
            const sources = [loco, ai];

            for (let i = 0; i < sources.length; i = i + 1) {
                const src = sources[i];
                if (!src) continue;

                let rec = null;
                if (typeof src.getEnemyState === 'function') {
                    rec = src.getEnemyState(ent.id);
                } else if (src.states && typeof src.states.get === 'function') {
                    rec = src.states.get(ent.id);
                } else if (src.enemies && typeof src.enemies.get === 'function') {
                    rec = src.enemies.get(ent.id);
                } else if (Array.isArray(src.enemies)) {
                    rec = src.enemies.find((item) => item && item.id === ent.id) || null;
                }

                if (rec) {
                    const pos = rec.position || rec.pos || rec;
                    if (pos && typeof pos.x === 'number' && typeof pos.z === 'number') {
                        ent.position.x = pos.x;
                        ent.position.y = typeof pos.y === 'number' ? pos.y : ent.position.y;
                        ent.position.z = pos.z;
                    }
                    if (typeof rec.yaw === 'number') {
                        ent.yaw = rec.yaw;
                    }
                    if (typeof rec.isCrouching === 'boolean') {
                        ent.isCrouching = rec.isCrouching;
                    }
                    if (typeof rec.alive === 'boolean' && !rec.alive && ent.alive) {
                        ent.markDead();
                    }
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
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            this.entities.forEach((ent) => {
                if (!ent) return;
                const prevX = ent.position.x;
                const prevZ = ent.position.z;

                const reportedSpeed = this._syncEntityFromExternalSources(ent);
                const dx = ent.position.x - prevX;
                const dz = ent.position.z - prevZ;
                const derivedSpeed = Math.hypot(dx, dz) / dt;
                const moveSpeed = typeof reportedSpeed === 'number' ? reportedSpeed : derivedSpeed;

                ent.update(dt, moveSpeed);
            });
        }

        createSoldier(id, spawnPos) {
            const entity = new SoldierRigEntity(id, this.scene, this._materials, spawnPos);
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
            this.entities.forEach((ent) => {
                ent.dispose();
            });
            this.entities.clear();
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clearAll();

            for (let i = 0; i < this._textures.length; i = i + 1) {
                const tex = this._textures[i];
                if (tex && typeof tex.dispose === 'function') {
                    tex.dispose();
                }
            }
            this._textures = [];

            if (this._materials) {
                const keys = Object.keys(this._materials);
                for (let i = 0; i < keys.length; i = i + 1) {
                    const mat = this._materials[keys[i]];
                    if (mat && typeof mat.dispose === 'function') {
                        mat.dispose();
                    }
                }
                this._materials = null;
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

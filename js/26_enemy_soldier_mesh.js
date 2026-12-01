/**
 * ============================================================================
 * 26_enemy_soldier_mesh.js
 * 敵軍特勤士兵（SAS / SDU 戰術風格）多層級 3D 模型、命中節點與肢體步態動畫系統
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
            armor: 0x1e2229,       // 戰術背心／護具深炭黑
            uniform: 0x2a2f37,     // SDU / SAS 深灰作戰服
            balaclava: 0x15181d,   // 深黑戰術頭套
            helmet: 0x191c22,      // 特勤頭盔外殼
            visor: 0x2d3748,       // 戰術燻黑護目鏡
            opticDot: 0xff3b30,    // 微弱紅點指示燈
            limb: 0x242830,        // 四肢作戰服
            pouch: 0x1b1e24,       // 彈匣袋／戰術腰帶
            rifle: 0x14171c,       // 突擊步槍深黑金屬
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
            this._flashedMeshes = [];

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

            // --- 1. 軀幹、戰術背心與腰帶 ---
            const shirtTorsoGeo = new THREE.BoxGeometry(0.44, 0.56, 0.23);
            this.torsoMesh = new THREE.Mesh(shirtTorsoGeo, m.uniform);
            this.torsoMesh.position.set(0, 1.14, 0);
            this.torsoMesh.castShadow = true;
            this.torsoMesh.receiveShadow = true;
            this.bodyPivot.add(this.torsoMesh);

            // 立領
            const collarMesh = new THREE.Mesh(
                new THREE.CylinderGeometry(0.115, 0.125, 0.08, 16),
                m.uniform
            );
            collarMesh.position.set(0, 1.43, -0.01);
            this.bodyPivot.add(collarMesh);

            // 戰術攜行背心（Plate Carrier）
            const carrierFront = new THREE.Mesh(
                new THREE.BoxGeometry(0.40, 0.44, 0.07),
                m.armor
            );
            carrierFront.position.set(0, 1.18, -0.125);
            carrierFront.castShadow = true;
            this.bodyPivot.add(carrierFront);

            const carrierBack = new THREE.Mesh(
                new THREE.BoxGeometry(0.40, 0.46, 0.065),
                m.armor
            );
            carrierBack.position.set(0, 1.18, 0.125);
            carrierBack.castShadow = true;
            this.bodyPivot.add(carrierBack);

            // 肩部快拆肩墊
            for (const side of [-1, 1]) {
                const shoulderPad = new THREE.Mesh(
                    new THREE.BoxGeometry(0.11, 0.045, 0.24),
                    m.armor
                );
                shoulderPad.position.set(side * 0.14, 1.40, 0);
                shoulderPad.rotation.z = -side * 0.14;
                this.bodyPivot.add(shoulderPad);
            }

            // 前胸 3 聯彈匣袋
            for (const offsetX of [-0.11, 0, 0.11]) {
                const magPouch = new THREE.Mesh(
                    new THREE.BoxGeometry(0.085, 0.16, 0.045),
                    m.pouch
                );
                magPouch.position.set(offsetX, 1.13, -0.172);
                this.bodyPivot.add(magPouch);
            }

            // 戰術腰帶與胯部護具
            const beltMesh = new THREE.Mesh(
                new THREE.BoxGeometry(0.46, 0.085, 0.25),
                m.pouch
            );
            beltMesh.position.set(0, 0.85, 0);
            beltMesh.castShadow = true;
            this.bodyPivot.add(beltMesh);

            const hipPouch = new THREE.Mesh(
                new THREE.BoxGeometry(0.07, 0.11, 0.12),
                m.pouch
            );
            hipPouch.position.set(-0.245, 0.84, 0.02);
            this.bodyPivot.add(hipPouch);

            // --- 2. 頭部、頭套、特勤頭盔與護目鏡 ---
            this.headGroup = new THREE.Group();
            this.headGroup.position.set(0, SOLDIER_SPECS.headCenterY, 0);
            this.bodyPivot.add(this.headGroup);

            const balaclavaGeo = new THREE.SphereGeometry(0.135, 18, 16);
            balaclavaGeo.scale(0.95, 1.12, 1.05);
            this.headMesh = new THREE.Mesh(balaclavaGeo, m.balaclava);
            this.headMesh.position.set(0, -0.01, 0);
            this.headMesh.castShadow = true;
            this.headGroup.add(this.headMesh);

            // 特勤頭盔圓頂
            const helmetDome = new THREE.Mesh(
                new THREE.SphereGeometry(0.152, 20, 16, 0, Math.PI * 2, 0, Math.PI * 0.62),
                m.helmet
            );
            helmetDome.position.set(0, 0.025, 0.005);
            helmetDome.castShadow = true;
            this.headGroup.add(helmetDome);

            // 頭盔前額夜視儀安裝座（NVG Shroud）
            const nvgMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.065, 0.055, 0.035),
                m.armor
            );
            nvgMount.position.set(0, 0.065, -0.142);
            nvgMount.rotation.x = -0.15;
            this.headGroup.add(nvgMount);

            // 頭盔側邊耳罩與配件軌
            for (const side of [-1, 1]) {
                const earCup = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.052, 0.052, 0.032, 14).rotateZ(Math.PI / 2),
                    m.armor
                );
                earCup.position.set(side * 0.145, -0.005, 0.01);
                this.headGroup.add(earCup);

                const sideRail = new THREE.Mesh(
                    new THREE.BoxGeometry(0.018, 0.026, 0.13),
                    m.pouch
                );
                sideRail.position.set(side * 0.152, 0.038, -0.005);
                this.headGroup.add(sideRail);
            }

            // 戰術護目鏡
            const goggleFrame = new THREE.Mesh(
                new THREE.BoxGeometry(0.23, 0.058, 0.032),
                m.pouch
            );
            goggleFrame.position.set(0, 0.015, -0.128);
            this.headGroup.add(goggleFrame);

            const goggleLens = new THREE.Mesh(
                new THREE.BoxGeometry(0.205, 0.042, 0.012),
                m.visor
            );
            goggleLens.position.set(0, 0.015, -0.143);
            this.headGroup.add(goggleLens);

            const sideIndicator = new THREE.Mesh(
                new THREE.SphereGeometry(0.011, 8, 8),
                m.opticDot
            );
            sideIndicator.position.set(0.158, 0.042, -0.055);
            this.headGroup.add(sideIndicator);

            // --- 3. 左臂、右臂與突擊步槍 ---
            const upperArmGeo = new THREE.BoxGeometry(0.12, 0.28, 0.12);
            const forearmGeo = new THREE.BoxGeometry(0.11, 0.26, 0.11);
            const elbowPadGeo = new THREE.BoxGeometry(0.128, 0.08, 0.128);
            const gloveGeo = new THREE.BoxGeometry(0.105, 0.11, 0.105);

            // 左臂（扶托護木）
            this.leftArmPivot = new THREE.Group();
            this.leftArmPivot.position.set(-0.29, 1.35, 0);

            const lUpper = new THREE.Mesh(upperArmGeo, m.limb);
            lUpper.position.set(0, -0.13, 0);
            lUpper.rotation.x = -0.58;
            lUpper.castShadow = true;
            this.leftArmPivot.add(lUpper);

            const lElbow = new THREE.Mesh(elbowPadGeo, m.armor);
            lElbow.position.set(0.01, -0.24, -0.11);
            this.leftArmPivot.add(lElbow);

            const lFore = new THREE.Mesh(forearmGeo, m.limb);
            lFore.position.set(0.04, -0.28, -0.24);
            lFore.rotation.x = -1.12;
            lFore.rotation.y = 0.22;
            lFore.castShadow = true;
            this.leftArmPivot.add(lFore);

            const lGlove = new THREE.Mesh(gloveGeo, m.pouch);
            lGlove.position.set(0.06, -0.32, -0.36);
            this.leftArmPivot.add(lGlove);

            this.bodyPivot.add(this.leftArmPivot);

            // 右臂 + 戰術突擊步槍
            this.rightArmPivot = new THREE.Group();
            this.rightArmPivot.position.set(0.29, 1.35, 0);

            const rUpper = new THREE.Mesh(upperArmGeo, m.limb);
            rUpper.position.set(0, -0.13, 0.02);
            rUpper.rotation.x = -0.45;
            rUpper.castShadow = true;
            this.rightArmPivot.add(rUpper);

            const rElbow = new THREE.Mesh(elbowPadGeo, m.armor);
            rElbow.position.set(0, -0.24, -0.05);
            this.rightArmPivot.add(rElbow);

            const rFore = new THREE.Mesh(forearmGeo, m.limb);
            rFore.position.set(-0.02, -0.29, -0.18);
            rFore.rotation.x = -1.05;
            rFore.rotation.y = -0.18;
            rFore.castShadow = true;
            this.rightArmPivot.add(rFore);

            const rGlove = new THREE.Mesh(gloveGeo, m.pouch);
            rGlove.position.set(-0.04, -0.32, -0.29);
            this.rightArmPivot.add(rGlove);

            // 突擊步槍組件（機匣、護木、槍管、瞄具座、槍托、彈匣）
            const rifleGroup = new THREE.Group();
            rifleGroup.position.set(-0.06, -0.31, -0.32);
            rifleGroup.rotation.y = 0.08;

            const receiver = new THREE.Mesh(
                new THREE.BoxGeometry(0.055, 0.075, 0.26),
                m.rifle
            );
            receiver.castShadow = true;
            rifleGroup.add(receiver);

            const handguard = new THREE.Mesh(
                new THREE.BoxGeometry(0.052, 0.062, 0.28),
                m.armor
            );
            handguard.position.set(0, 0.005, -0.25);
            handguard.castShadow = true;
            rifleGroup.add(handguard);

            const barrel = new THREE.Mesh(
                new THREE.CylinderGeometry(0.012, 0.014, 0.20, 10).rotateX(Math.PI / 2),
                m.rifle
            );
            barrel.position.set(0, 0.008, -0.46);
            rifleGroup.add(barrel);

            const opticBody = new THREE.Mesh(
                new THREE.BoxGeometry(0.042, 0.036, 0.085),
                m.pouch
            );
            opticBody.position.set(0, 0.054, -0.02);
            rifleGroup.add(opticBody);

            const stockMesh = new THREE.Mesh(
                new THREE.BoxGeometry(0.048, 0.095, 0.18),
                m.armor
            );
            stockMesh.position.set(0, -0.015, 0.20);
            rifleGroup.add(stockMesh);

            const magMesh = new THREE.Mesh(
                new THREE.BoxGeometry(0.036, 0.14, 0.065),
                m.pouch
            );
            magMesh.position.set(0, -0.095, -0.05);
            magMesh.rotation.x = 0.18;
            rifleGroup.add(magMesh);

            this.rightArmPivot.add(rifleGroup);
            this.bodyPivot.add(this.rightArmPivot);

            // --- 4. 左右腿、護膝與作戰靴 ---
            const thighGeo = new THREE.BoxGeometry(0.165, 0.40, 0.175);
            const shinGeo = new THREE.BoxGeometry(0.145, 0.36, 0.155);
            const kneePadGeo = new THREE.BoxGeometry(0.155, 0.095, 0.045);
            const bootGeo = new THREE.BoxGeometry(0.155, 0.11, 0.24);

            this.leftLegPivot = new THREE.Group();
            this.leftLegPivot.position.set(-0.125, 0.82, 0);

            const lThigh = new THREE.Mesh(thighGeo, m.uniform);
            lThigh.position.set(0, -0.19, 0);
            lThigh.castShadow = true;
            this.leftLegPivot.add(lThigh);

            const lKnee = new THREE.Mesh(kneePadGeo, m.armor);
            lKnee.position.set(0, -0.38, -0.085);
            this.leftLegPivot.add(lKnee);

            const lShin = new THREE.Mesh(shinGeo, m.uniform);
            lShin.position.set(0, -0.55, 0);
            lShin.castShadow = true;
            this.leftLegPivot.add(lShin);

            const lBoot = new THREE.Mesh(bootGeo, m.pouch);
            lBoot.position.set(0, -0.765, -0.035);
            lBoot.castShadow = true;
            this.leftLegPivot.add(lBoot);

            this.bodyPivot.add(this.leftLegPivot);

            this.rightLegPivot = new THREE.Group();
            this.rightLegPivot.position.set(0.125, 0.82, 0);

            const rThigh = new THREE.Mesh(thighGeo, m.uniform);
            rThigh.position.set(0, -0.19, 0);
            rThigh.castShadow = true;
            this.rightLegPivot.add(rThigh);

            const rKnee = new THREE.Mesh(kneePadGeo, m.armor);
            rKnee.position.set(0, -0.38, -0.085);
            this.rightLegPivot.add(rKnee);

            const rShin = new THREE.Mesh(shinGeo, m.uniform);
            rShin.position.set(0, -0.55, 0);
            rShin.castShadow = true;
            this.rightLegPivot.add(rShin);

            const rBoot = new THREE.Mesh(bootGeo, m.pouch);
            rBoot.position.set(0, -0.765, -0.035);
            rBoot.castShadow = true;
            this.rightLegPivot.add(rBoot);

            this.bodyPivot.add(this.rightLegPivot);

            this._flashTargets = [
                { mesh: this.torsoMesh, origMat: m.uniform },
                { mesh: carrierFront, origMat: m.armor },
                { mesh: carrierBack, origMat: m.armor },
                { mesh: this.headMesh, origMat: m.balaclava },
                { mesh: helmetDome, origMat: m.helmet }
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

            const p = SOLDIER_SPECS.palette;
            this._materials = {
                armor: new THREE.MeshStandardMaterial({ color: p.armor, roughness: 0.52, metalness: 0.42 }),
                uniform: new THREE.MeshStandardMaterial({ color: p.uniform, roughness: 0.76, metalness: 0.14 }),
                balaclava: new THREE.MeshStandardMaterial({ color: p.balaclava, roughness: 0.85, metalness: 0.08 }),
                helmet: new THREE.MeshStandardMaterial({ color: p.helmet, roughness: 0.38, metalness: 0.62 }),
                visor: new THREE.MeshPhysicalMaterial({
                    color: p.visor,
                    roughness: 0.14,
                    metalness: 0.75,
                    clearcoat: 0.8,
                    clearcoatRoughness: 0.1
                }),
                opticDot: new THREE.MeshBasicMaterial({ color: p.opticDot }),
                limb: new THREE.MeshStandardMaterial({ color: p.limb, roughness: 0.72, metalness: 0.16 }),
                pouch: new THREE.MeshStandardMaterial({ color: p.pouch, roughness: 0.65, metalness: 0.25 }),
                rifle: new THREE.MeshStandardMaterial({ color: p.rifle, roughness: 0.32, metalness: 0.85 }),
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

(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('27_enemy_upper_lower_ik.js requires 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;

    const IK_CONFIG = Object.freeze({
        maxTorsoYaw: 0.72,
        maxHeadYaw: 0.52,
        minAimPitch: -0.62,
        maxAimPitch: 0.62,
        torsoAimPitchRatio: 0.14,
        headAimPitchRatio: 0.64,
        aimSmoothRate: 14.0,

        standingShoulderY: 1.345,
        crouchShoulderY: 1.00,
        upperArmAimPitchWeight: 0.34,
        upperArmTorsoYawWeight: 0.14,
        upperArmAbduction: 0.11,
        crouchUpperArmAbduction: 0.04,
        crouchRibHugOffset: 0.055,
        upperArmBobAmp: 0.024,
        crouchBobScale: 0.25,

        foreArmAimPitchWeight: 0.24,
        foreArmSpringStiffness: 58.0,
        foreArmSpringDamping: 13.5,
        foreArmAccelPitchGain: 0.036,
        foreArmAccelYawGain: 0.032,
        foreArmRecoilGain: 0.24,
        wristCounterGain: 0.65,

        // 常態坐低身姿：骨盆下沉、雙腳岔開約 45°（左右各約 0.39 rad）、微前傾與視線微後翹
        baseLowPelvisY: -0.14,
        crouchPelvisY: -0.34,
        slidePelvisY: -0.22,
        pelvisBobAmp: 0.036,
        pelvisSwayXAmp: 0.045,
        pelvisYawAmp: 0.13,
        pelvisRollAmp: 0.072,

        idleForwardLean: 0.075,
        forwardLeanPitch: 0.13,
        crouchSpineStraightness: 0.86,
        backwardLeanPitch: -0.09,
        backwardArchPitch: -0.07,
        headUpTilt: -0.085,
        backwardCadenceMult: 1.15,
        backwardStrideScale: 0.72,
        crouchStrideScale: 0.72,
        crabCadenceMult: 1.08,
        crabSideSwing: 0.36,
        crabCounterTorsoGain: 0.94,

        // 雙腿岔開約 45 度（45° ≈ 0.785 rad，左右各約 0.392 rad，帶自然鬆動）
        stanceSpreadAngle: 0.392,
        spreadLooseAmp: 0.055,

        // 大腿前擺（+）、後擺（-）；小腿斜率在任何時刻嚴格小於大腿斜率
        kneeLocalY: -0.365,
        ankleLocalY: -0.345,
        standHipPitch: 0.12,
        standKneePitch: -0.20,
        standAnklePitch: 0.08,
        crouchHipPitch: 0.92,
        crouchKneePitch: -1.16,
        crouchAnklePitch: 0.24,

        thighSwingRange: 0.92,
        shinSwingShareOfThigh: 0.45,
        shinSlopeRatioCap: 0.65,

        fireKickImpulse: 0.15,
        fireKickDecay: 20.0,
        flinchDecay: 15.0,
        flinchPitchCap: 0.22,
        flinchYawCap: 0.18,
        flinchRollCap: 0.14
    });

    function clampNum(val, min, max) {
        if (typeof val !== 'number' || Number.isNaN(val)) return min;
        if (val < min) return min;
        if (val > max) return max;
        return val;
    }

    function lerpNum(a, b, t) {
        return a + (b - a) * t;
    }

    function expAlpha(rate, dt) {
        const r = Math.max(0.001, rate);
        const d = clampNum(dt, 0.0001, 0.1);
        return 1.0 - Math.exp(-r * d);
    }

    function wrapAngle(rad) {
        let a = rad;
        while (a > Math.PI) a -= Math.PI * 2.0;
        while (a < -Math.PI) a += Math.PI * 2.0;
        return a;
    }

    function lerpAngle(cur, target, t) {
        return wrapAngle(cur + wrapAngle(target - cur) * t);
    }

    function smoothstep01(edge0, edge1, x) {
        const span = edge1 - edge0;
        if (Math.abs(span) < 1e-6) return x >= edge1 ? 1.0 : 0.0;
        const n = clampNum((x - edge0) / span, 0.0, 1.0);
        return n * n * (3.0 - 2.0 * n);
    }

    function findDescendantByName(root, tokens) {
        if (!root || !Array.isArray(root.children)) return null;
        for (let i = 0; i < root.children.length; i = i + 1) {
            const child = root.children[i];
            if (!child) continue;
            const lower = String(child.name || '').toLowerCase();
            for (let k = 0; k < tokens.length; k = k + 1) {
                if (lower.indexOf(tokens[k]) !== -1) return child;
            }
            const found = findDescendantByName(child, tokens);
            if (found) return found;
        }
        return null;
    }

    function ensureArmRig(armPivot) {
        if (!armPivot) {
            return { shoulder: null, upperArm: null, foreArm: null, wrist: null };
        }
        if (!armPivot.userData) armPivot.userData = {};
        if (armPivot.userData.ikArmRig) return armPivot.userData.ikArmRig;

        const upperArm = findDescendantByName(armPivot, ['upperjoint', 'upperarm', 'upper_arm']) || armPivot;
        const foreArm = findDescendantByName(armPivot, ['forearmjoint', 'forearm', 'fore_arm', 'lowerarm', 'lower_arm']) || null;
        const wrist = findDescendantByName(armPivot, ['handjoint', 'handmesh', 'wrist', 'palm', 'hand']) || null;

        const rig = {
            shoulder: armPivot,
            upperArm: upperArm,
            foreArm: foreArm,
            wrist: wrist,
            baseShoulderPos: { x: armPivot.position.x, y: armPivot.position.y, z: armPivot.position.z },
            baseUpperRot: { x: upperArm.rotation.x, y: upperArm.rotation.y, z: upperArm.rotation.z },
            baseForeRot: foreArm
                ? { x: foreArm.rotation.x, y: foreArm.rotation.y, z: foreArm.rotation.z }
                : { x: 0.0, y: 0.0, z: 0.0 },
            baseWristRot: wrist
                ? { x: wrist.rotation.x, y: wrist.rotation.y, z: wrist.rotation.z }
                : { x: 0.0, y: 0.0, z: 0.0 }
        };

        armPivot.userData.ikArmRig = rig;
        return rig;
    }

    function ensureLegRig(THREE, legPivot, label) {
        if (!legPivot) {
            return { hip: null, knee: null, ankle: null };
        }
        if (!legPivot.userData) legPivot.userData = {};
        if (legPivot.userData.ikLegRig) return legPivot.userData.ikLegRig;
        if (!THREE) {
            return { hip: legPivot, knee: null, ankle: null };
        }

        const hipGroup = new THREE.Group();
        hipGroup.name = (legPivot.name || label || 'Leg') + '_IKHip';

        const kneeGroup = new THREE.Group();
        kneeGroup.name = (legPivot.name || label || 'Leg') + '_IKKnee';
        kneeGroup.position.set(0.0, IK_CONFIG.kneeLocalY, 0.0);

        const ankleGroup = new THREE.Group();
        ankleGroup.name = (legPivot.name || label || 'Leg') + '_IKAnkle';
        ankleGroup.position.set(0.0, IK_CONFIG.ankleLocalY, 0.0);

        const children = Array.isArray(legPivot.children) ? legPivot.children.slice() : [];
        for (let i = 0; i < children.length; i = i + 1) {
            const child = children[i];
            if (!child) continue;
            const lower = String(child.name || '').toLowerCase();
            const ly = child.position && typeof child.position.y === 'number' ? child.position.y : 0.0;

            legPivot.remove(child);

            const isFoot = ly <= -0.58
                || lower.indexOf('boot') !== -1
                || lower.indexOf('foot') !== -1
                || lower.indexOf('ankle') !== -1
                || lower.indexOf('toe') !== -1;

            const isShin = !isFoot
                && (ly <= -0.22
                    || lower.indexOf('shin') !== -1
                    || lower.indexOf('calf') !== -1
                    || lower.indexOf('knee') !== -1);

            if (isFoot) {
                child.position.y = ly - (IK_CONFIG.kneeLocalY + IK_CONFIG.ankleLocalY);
                ankleGroup.add(child);
            } else if (isShin) {
                child.position.y = ly - IK_CONFIG.kneeLocalY;
                kneeGroup.add(child);
            } else {
                hipGroup.add(child);
            }
        }

        kneeGroup.add(ankleGroup);
        hipGroup.add(kneeGroup);
        legPivot.add(hipGroup);

        const rig = { hip: hipGroup, knee: kneeGroup, ankle: ankleGroup };
        legPivot.userData.ikLegRig = rig;
        return rig;
    }

    function sampleGaitCycle(phase) {
        const twoPi = Math.PI * 2.0;
        const u = (((phase / twoPi) % 1.0) + 1.0) % 1.0;

        const isStance = u < 0.5;
        const stanceT = isStance ? u * 2.0 : 1.0;
        const swingT = !isStance ? (u - 0.5) * 2.0 : 0.0;

        const heelStrike = 1.0 - smoothstep01(0.0, 0.28, stanceT);
        const footRoll = smoothstep01(0.16, 0.52, stanceT) * (1.0 - smoothstep01(0.66, 0.94, stanceT));
        const toePush = smoothstep01(0.62, 1.0, stanceT);

        const swingArc = Math.sin(swingT * Math.PI);
        const rearProbe = smoothstep01(0.55, 0.95, swingT);

        return {
            isStance: isStance,
            stanceT: stanceT,
            swingT: swingT,
            heelStrike: heelStrike,
            footRoll: footRoll,
            toePush: toePush,
            swingArc: swingArc,
            rearProbe: rearProbe
        };
    }

    class EnemyUpperLowerIKSystem {
        constructor() {
            this.initialized = false;
            this.soldierManager = null;
            this._states = new Map();
            this._unsubs = [];
        }

        initialize(options) {
            const opts = options || {};
            this.soldierManager = opts.soldierManager || TacticalWarfare.EnemySoldierMesh || null;
            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }
            return this;
        }

        init(options) {
            return this.initialize(options);
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            if (Events.ENEMY_HIT) {
                this._unsubs.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!id) return;
                        const dmg = payload && typeof payload.damage === 'number' ? payload.damage : 25.0;
                        const amt = clampNum(dmg / 50.0, 0.2, 1.25);
                        const side = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
                            ? clampNum(payload.hitDir.x, -1.0, 1.0)
                            : 0.0;
                        this.triggerHitFlinch(id, amt, side);
                    })
                );
            }

            if (Events.ENEMY_KILL) {
                this._unsubs.push(
                    EventBus.on(Events.ENEMY_KILL, (payload) => {
                        const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (id) this._states.delete(id);
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubs.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this._states.clear();
                    })
                );
            }
        }

        _getState(id) {
            let st = this._states.get(id);
            if (!st) {
                st = {
                    phase: Math.random() * Math.PI * 2.0,
                    idleBreathPhase: Math.random() * Math.PI * 2.0,
                    moveBlend: 0.0,
                    crouchBlend: 0.0,
                    slideBlend: 0.0,
                    forwardBlend: 0.0,
                    backwardBlend: 0.0,
                    crabBlend: 0.0,

                    torsoYaw: 0.0,
                    torsoPitch: 0.0,
                    headYaw: 0.0,
                    headPitch: 0.0,
                    aimPitch: 0.0,

                    prevVx: 0.0,
                    prevVz: 0.0,
                    accelX: 0.0,
                    accelZ: 0.0,

                    forePitch: 0.0,
                    foreYaw: 0.0,
                    foreVelPitch: 0.0,
                    foreVelYaw: 0.0,

                    fireKick: 0.0,
                    flinchPitch: 0.0,
                    flinchYaw: 0.0,
                    flinchRoll: 0.0
                };
                this._states.set(id, st);
            }
            return st;
        }

        triggerEnemyFireKick(soldierId) {
            if (!soldierId) return;
            const st = this._getState(soldierId);
            st.fireKick = clampNum(st.fireKick + IK_CONFIG.fireKickImpulse, 0.0, 0.42);
            st.foreVelPitch = clampNum(st.foreVelPitch + 1.85, -4.5, 4.5);
        }

        triggerHitFlinch(soldierId, intensity, dirSign) {
            if (!soldierId) return;
            const st = this._getState(soldierId);
            const mag = clampNum(typeof intensity === 'number' ? intensity : 0.65, 0.15, 1.25);
            const side = typeof dirSign === 'number' ? clampNum(dirSign, -1.0, 1.0) : 0.0;

            st.flinchPitch = clampNum(st.flinchPitch + IK_CONFIG.flinchPitchCap * mag, -IK_CONFIG.flinchPitchCap, IK_CONFIG.flinchPitchCap);
            st.flinchYaw = clampNum(st.flinchYaw + side * IK_CONFIG.flinchYawCap * mag, -IK_CONFIG.flinchYawCap, IK_CONFIG.flinchYawCap);
            st.flinchRoll = clampNum(st.flinchRoll - side * IK_CONFIG.flinchRollCap * mag, -IK_CONFIG.flinchRollCap, IK_CONFIG.flinchRollCap);
        }

        _classifyLocomotion(soldier, ctx) {
            const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
            const vx = vel && typeof vel.x === 'number' ? vel.x : 0.0;
            const vz = vel && typeof vel.z === 'number' ? vel.z : 0.0;
            const horizSpeed = Math.hypot(vx, vz);

            const explicitSpeed = typeof ctx.moveSpeed === 'number' && !Number.isNaN(ctx.moveSpeed)
                ? Math.max(0.0, ctx.moveSpeed)
                : 0.0;
            const speed = horizSpeed > 0.05 ? horizSpeed : explicitSpeed;

            const isCrouching = Boolean(ctx.isCrouching || soldier.isCrouching);
            const isSliding = Boolean(ctx.isSliding || soldier.isSliding);

            const rootYaw = soldier.rootGroup
                && soldier.rootGroup.rotation
                && typeof soldier.rootGroup.rotation.y === 'number'
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

            let forwardSpeed = 0.0;
            let rightSpeed = 0.0;

            if (horizSpeed > 0.08) {
                const fwdX = -Math.sin(rootYaw);
                const fwdZ = -Math.cos(rootYaw);
                const rightX = Math.cos(rootYaw);
                const rightZ = -Math.sin(rootYaw);
                forwardSpeed = vx * fwdX + vz * fwdZ;
                rightSpeed = vx * rightX + vz * rightZ;
            } else if (speed > 0.08) {
                forwardSpeed = speed;
            }

            const isMoving = speed > 0.1 || isSliding;
            const isCrab = isMoving && Math.abs(rightSpeed) > Math.max(0.16, Math.abs(forwardSpeed) * 0.62);
            const isBackward = isMoving && !isCrab && forwardSpeed < -0.12;
            const isForward = isMoving && !isCrab && !isBackward;

            return {
                vx: vx,
                vz: vz,
                speed: speed,
                forwardSpeed: forwardSpeed,
                rightSpeed: rightSpeed,
                isMoving: isMoving,
                isForward: isForward,
                isBackward: isBackward,
                isCrab: isCrab,
                isCrouching: isCrouching,
                isSliding: isSliding
            };
        }

        _stepInertia(st, dt, loc) {
            const safeDt = Math.max(0.006, dt);

            st.fireKick *= Math.exp(-IK_CONFIG.fireKickDecay * safeDt);
            const flinchExp = Math.exp(-IK_CONFIG.flinchDecay * safeDt);
            st.flinchPitch *= flinchExp;
            st.flinchYaw *= flinchExp;
            st.flinchRoll *= flinchExp;

            const rawAx = (loc.vx - st.prevVx) / safeDt;
            const rawAz = (loc.vz - st.prevVz) / safeDt;
            st.prevVx = loc.vx;
            st.prevVz = loc.vz;

            const axAlpha = expAlpha(14.0, safeDt);
            st.accelX = lerpNum(st.accelX, rawAx, axAlpha);
            st.accelZ = lerpNum(st.accelZ, rawAz, axAlpha);

            const targetForePitch = clampNum(
                -st.accelZ * IK_CONFIG.foreArmAccelPitchGain + st.fireKick * IK_CONFIG.foreArmRecoilGain,
                -0.25,
                0.25
            );
            const targetForeYaw = clampNum(
                -st.accelX * IK_CONFIG.foreArmAccelYawGain,
                -0.22,
                0.22
            );

            const fPitch = (targetForePitch - st.forePitch) * IK_CONFIG.foreArmSpringStiffness
                - st.foreVelPitch * IK_CONFIG.foreArmSpringDamping;
            const fYaw = (targetForeYaw - st.foreYaw) * IK_CONFIG.foreArmSpringStiffness
                - st.foreVelYaw * IK_CONFIG.foreArmSpringDamping;

            st.foreVelPitch = clampNum(st.foreVelPitch + fPitch * safeDt, -5.0, 5.0);
            st.foreVelYaw = clampNum(st.foreVelYaw + fYaw * safeDt, -5.0, 5.0);

            st.forePitch = clampNum(st.forePitch + st.foreVelPitch * safeDt, -0.26, 0.26);
            st.foreYaw = clampNum(st.foreYaw + st.foreVelYaw * safeDt, -0.24, 0.24);
        }

        _stepPelvisAndLegs(THREE, soldier, st, dt, loc) {
            const blendAlpha = expAlpha(10.0, dt);
            const fastAlpha = expAlpha(12.0, dt);

            st.moveBlend = lerpNum(st.moveBlend, loc.isMoving ? 1.0 : 0.0, blendAlpha);
            st.crouchBlend = lerpNum(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, blendAlpha);
            st.slideBlend = lerpNum(st.slideBlend, loc.isSliding ? 1.0 : 0.0, fastAlpha);
            st.forwardBlend = lerpNum(st.forwardBlend, loc.isForward ? 1.0 : 0.0, blendAlpha);
            st.backwardBlend = lerpNum(st.backwardBlend, loc.isBackward ? 1.0 : 0.0, blendAlpha);
            st.crabBlend = lerpNum(st.crabBlend, loc.isCrab ? 1.0 : 0.0, blendAlpha);

            st.idleBreathPhase += dt * 1.9;
            const idleLoose = Math.sin(st.idleBreathPhase) * (1.0 - 0.65 * st.moveBlend);

            const speedNorm = clampNum(loc.speed / 3.8, 0.0, 1.35);
            let cadence = 2.65 + speedNorm * 2.85;
            if (loc.isBackward) cadence *= IK_CONFIG.backwardCadenceMult;
            else if (loc.isCrab) cadence *= IK_CONFIG.crabCadenceMult;
            else if (loc.isCrouching) cadence *= 0.88;

            if (loc.isMoving && st.moveBlend > 0.02) {
                st.phase += cadence * dt * (0.45 + 0.55 * st.moveBlend);
            }

            const leftGait = sampleGaitCycle(st.phase);
            const rightGait = sampleGaitCycle(st.phase + Math.PI);

            // 無論何時都維持坐低身姿：基礎低重心 + 額外蹲姿下沉 + 滑行下沉
            const lowStanceDrop = IK_CONFIG.baseLowPelvisY * (1.0 - 0.55 * st.crouchBlend);
            const crouchDrop = IK_CONFIG.crouchPelvisY * st.crouchBlend;
            const slideDrop = IK_CONFIG.slidePelvisY * st.slideBlend;

            const bobScale = (1.0 - (1.0 - IK_CONFIG.crouchBobScale) * st.crouchBlend) * (0.35 + 0.65 * st.moveBlend);
            const pelvisBobY = -Math.abs(Math.sin(st.phase)) * IK_CONFIG.pelvisBobAmp * bobScale
                + idleLoose * 0.008;
            const pelvisSwayX = Math.sin(st.phase) * IK_CONFIG.pelvisSwayXAmp * (0.25 + 0.75 * st.moveBlend)
                + idleLoose * 0.012;
            const pelvisYaw = Math.sin(st.phase) * IK_CONFIG.pelvisYawAmp * st.moveBlend
                + idleLoose * 0.025;
            const pelvisRoll = -Math.cos(st.phase) * IK_CONFIG.pelvisRollAmp * (0.2 + 0.8 * st.moveBlend);

            // 身體微微前斜（常態微前傾 + 移動前傾，蹲姿時適度收斂避免過度前栽）
            const spineStraight = 1.0 - IK_CONFIG.crouchSpineStraightness * st.crouchBlend;
            const baseFwdTilt = IK_CONFIG.idleForwardLean * (0.45 + 0.55 * spineStraight);
            const fwdLean = baseFwdTilt + IK_CONFIG.forwardLeanPitch * st.forwardBlend * st.moveBlend * spineStraight;
            const bwdLean = IK_CONFIG.backwardLeanPitch * st.backwardBlend * st.moveBlend * (1.0 - 0.5 * st.crouchBlend);
            const crabPelvisYaw = loc.isCrab ? clampNum(loc.rightSpeed * 0.18, -0.24, 0.24) * st.crabBlend : 0.0;

            if (soldier.bodyPivot) {
                soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, pelvisSwayX, fastAlpha);
                soldier.bodyPivot.position.y = lerpNum(
                    soldier.bodyPivot.position.y,
                    lowStanceDrop + crouchDrop + slideDrop + pelvisBobY,
                    fastAlpha
                );
                soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, 0.0, fastAlpha);

                soldier.bodyPivot.rotation.x = lerpNum(
                    soldier.bodyPivot.rotation.x,
                    fwdLean + bwdLean + 0.30 * st.slideBlend + st.flinchPitch * 0.35,
                    blendAlpha
                );
                soldier.bodyPivot.rotation.y = lerpNum(soldier.bodyPivot.rotation.y, pelvisYaw + crabPelvisYaw, blendAlpha);
                soldier.bodyPivot.rotation.z = lerpNum(soldier.bodyPivot.rotation.z, pelvisRoll + st.flinchRoll * 0.35, blendAlpha);
            }

            const strideScale = loc.isBackward
                ? IK_CONFIG.backwardStrideScale
                : (loc.isCrouching ? IK_CONFIG.crouchStrideScale : 1.0);
            const strideAmp = clampNum(0.56 + speedNorm * 0.44, 0.56, IK_CONFIG.thighSwingRange) * strideScale * st.moveBlend;
            const hipAlpha = expAlpha(14.5, dt);
            const shinAlpha = expAlpha(9.0, dt);
            const safeDt = Math.max(0.004, dt);

            const applyLeg = (legPivot, gait, sideSign, name) => {
                if (!legPivot) return;
                const rig = ensureLegRig(THREE, legPivot, name);

                const baseHip = lerpNum(IK_CONFIG.standHipPitch, IK_CONFIG.crouchHipPitch, st.crouchBlend);
                const baseKnee = lerpNum(IK_CONFIG.standKneePitch, IK_CONFIG.crouchKneePitch, st.crouchBlend);
                const baseAnkle = lerpNum(IK_CONFIG.standAnklePitch, IK_CONFIG.crouchAnklePitch, st.crouchBlend);

                let hipPitch = baseHip;
                let kneePitch = baseKnee;
                let anklePitch = baseAnkle;

                // 雙腿岔開約 45 度（左右各約 0.392 rad），帶自然鬆動
                const looseSpread = idleLoose * IK_CONFIG.spreadLooseAmp * sideSign;
                let rollZ = sideSign * IK_CONFIG.stanceSpreadAngle + looseSpread;

                if (loc.isCrab && st.crabBlend > 0.05) {
                    const rightDir = loc.rightSpeed >= 0.0 ? 1.0 : -1.0;
                    const lead = gait.swingArc;
                    const follow = gait.footRoll + gait.toePush * 0.5;

                    if (rightDir > 0.0) {
                        rollZ += sideSign > 0.0
                            ? -IK_CONFIG.crabSideSwing * lead * st.crabBlend
                            : -IK_CONFIG.crabSideSwing * 0.55 * follow * st.crabBlend;
                    } else {
                        rollZ += sideSign < 0.0
                            ? IK_CONFIG.crabSideSwing * lead * st.crabBlend
                            : IK_CONFIG.crabSideSwing * 0.55 * follow * st.crabBlend;
                    }

                    const crabHipSwing = gait.swingArc * strideAmp * 0.72;
                    hipPitch = baseHip + crabHipSwing;
                    kneePitch = baseKnee - crabHipSwing * IK_CONFIG.shinSwingShareOfThigh;
                    anklePitch = baseAnkle + crabHipSwing * 0.28;
                } else if (loc.isBackward && st.backwardBlend > 0.05) {
                    const probeLift = gait.isStance ? 0.0 : gait.swingArc * strideAmp * 0.88;
                    const probeBack = gait.isStance ? 0.0 : gait.rearProbe * 0.25 * st.backwardBlend;
                    const backHipSwing = probeLift - probeBack;

                    hipPitch = baseHip + backHipSwing;
                    kneePitch = baseKnee - Math.abs(backHipSwing) * IK_CONFIG.shinSwingShareOfThigh * 0.75;
                    anklePitch = baseAnkle
                        + gait.toePush * 0.14 * st.backwardBlend
                        - gait.rearProbe * 0.10 * st.backwardBlend;
                } else {
                    // 大腿前擺為正（+）、後擺為負（-）；小腿斜率在任何時刻都小於大腿斜率
                    const swingAngle = gait.isStance
                        ? lerpNum(1.0, -1.0, gait.stanceT) * strideAmp
                        : lerpNum(-1.0, 1.0, gait.swingT) * strideAmp;

                    const hipLift = gait.isStance ? 0.0 : gait.swingArc * 0.22 * st.moveBlend;
                    hipPitch = baseHip + swingAngle + hipLift;

                    const shinFollow = Math.abs(swingAngle) * IK_CONFIG.shinSwingShareOfThigh
                        + (gait.isStance ? gait.heelStrike * 0.08 : gait.swingArc * 0.18) * st.moveBlend;
                    kneePitch = baseKnee - shinFollow;

                    anklePitch = baseAnkle
                        - gait.heelStrike * 0.12 * st.moveBlend
                        + gait.toePush * 0.16 * st.moveBlend;
                }

                legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, hipAlpha);
                legPivot.rotation.z = lerpNum(legPivot.rotation.z, rollZ, hipAlpha);

                let actualHipDelta = 0.0;
                if (rig.hip) {
                    const prevHip = rig.hip.rotation.x;
                    const nextHip = lerpNum(prevHip, hipPitch, hipAlpha);
                    rig.hip.rotation.x = nextHip;
                    actualHipDelta = nextHip - prevHip;
                }

                if (rig.knee) {
                    const prevKnee = rig.knee.rotation.x;
                    const desiredKnee = lerpNum(prevKnee, kneePitch, shinAlpha);
                    const desiredKneeDelta = desiredKnee - prevKnee;

                    // 任何時刻小腿斜率（|d(knee)/dt|）都嚴格小於大腿斜率（|d(hip)/dt|）
                    const hipSlopeMag = Math.abs(actualHipDelta) / safeDt;
                    const maxAllowedKneeDelta = hipSlopeMag * IK_CONFIG.shinSlopeRatioCap * safeDt;
                    const clampedKneeDelta = clampNum(desiredKneeDelta, -maxAllowedKneeDelta, maxAllowedKneeDelta);
                    rig.knee.rotation.x = prevKnee + clampedKneeDelta;
                }

                if (rig.ankle) {
                    rig.ankle.rotation.x = lerpNum(rig.ankle.rotation.x, anklePitch, hipAlpha);
                }
            };

            applyLeg(soldier.leftLegPivot, leftGait, -1.0, 'LeftLeg');
            applyLeg(soldier.rightLegPivot, rightGait, 1.0, 'RightLeg');
        }

        _stepUpperBody(soldier, st, dt, ctx) {
            const hasTarget = Boolean(ctx.hasTarget && ctx.aimTarget);
            const pos = soldier.position || (soldier.rootGroup && soldier.rootGroup.position) || null;
            const rootYaw = soldier.rootGroup
                && soldier.rootGroup.rotation
                && typeof soldier.rootGroup.rotation.y === 'number'
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

            let targetTorsoYaw = 0.0;
            let targetHeadYaw = 0.0;
            let targetAimPitch = 0.0;

            if (hasTarget && pos) {
                const ox = pos.x;
                const oy = (typeof pos.y === 'number' ? pos.y : 0.0)
                    + lerpNum(IK_CONFIG.standingShoulderY, IK_CONFIG.crouchShoulderY, st.crouchBlend)
                    + IK_CONFIG.baseLowPelvisY * (1.0 - 0.55 * st.crouchBlend)
                    - IK_CONFIG.slidePelvisY * st.slideBlend;
                const oz = pos.z;

                const dx = ctx.aimTarget.x - ox;
                const dy = ctx.aimTarget.y - oy;
                const dz = ctx.aimTarget.z - oz;
                const horizDist = Math.max(0.05, Math.hypot(dx, dz));
                const worldYaw = Math.atan2(-dx, -dz);
                const relYaw = wrapAngle(worldYaw - rootYaw);

                targetTorsoYaw = clampNum(relYaw * 0.65, -IK_CONFIG.maxTorsoYaw, IK_CONFIG.maxTorsoYaw);
                targetHeadYaw = clampNum(relYaw - targetTorsoYaw, -IK_CONFIG.maxHeadYaw, IK_CONFIG.maxHeadYaw);
                targetAimPitch = clampNum(Math.atan2(dy, horizDist), IK_CONFIG.minAimPitch, IK_CONFIG.maxAimPitch);
            }

            const aimAlpha = expAlpha(IK_CONFIG.aimSmoothRate, dt);
            st.torsoYaw = lerpAngle(st.torsoYaw, targetTorsoYaw, aimAlpha);
            st.headYaw = lerpAngle(st.headYaw, targetHeadYaw, aimAlpha);
            st.aimPitch = lerpNum(st.aimPitch, targetAimPitch, aimAlpha);
            st.torsoPitch = lerpNum(st.torsoPitch, targetAimPitch * IK_CONFIG.torsoAimPitchRatio, aimAlpha);
            st.headPitch = lerpNum(st.headPitch, targetAimPitch * IK_CONFIG.headAimPitchRatio, aimAlpha);

            const pelvisYaw = soldier.bodyPivot
                && soldier.bodyPivot.rotation
                && typeof soldier.bodyPivot.rotation.y === 'number'
                ? soldier.bodyPivot.rotation.y
                : 0.0;
            const counterCrabYaw = -pelvisYaw * IK_CONFIG.crabCounterTorsoGain;
            const backArch = IK_CONFIG.backwardArchPitch * st.backwardBlend * st.moveBlend;

            if (soldier.torsoMesh) {
                soldier.torsoMesh.rotation.y = clampNum(
                    st.torsoYaw + counterCrabYaw + st.flinchYaw * 0.4,
                    -Math.PI * 0.6,
                    Math.PI * 0.6
                );
                soldier.torsoMesh.rotation.x = clampNum(
                    st.torsoPitch + backArch - st.flinchPitch * 0.35 - st.fireKick * 0.16,
                    -0.7,
                    0.7
                );
                soldier.torsoMesh.rotation.z = clampNum(st.flinchRoll * 0.35, -0.35, 0.35);
            }

            // 視角／頭部微微後翹一點點（Three.js 中負 X 旋轉為抬頭／視線後翹）
            if (soldier.headGroup) {
                soldier.headGroup.rotation.y = clampNum(
                    st.torsoYaw + st.headYaw + st.flinchYaw * 0.25,
                    -Math.PI * 0.7,
                    Math.PI * 0.7
                );
                soldier.headGroup.rotation.x = clampNum(
                    st.headPitch + IK_CONFIG.headUpTilt - st.flinchPitch * 0.4,
                    -0.8,
                    0.8
                );
                soldier.headGroup.rotation.z = clampNum(st.flinchRoll * 0.4, -0.35, 0.35);
            }

            if (soldier.weaponHoldGroup) {
                const holdAlpha = expAlpha(20.0, dt);
                const lift = -st.aimPitch;
                soldier.weaponHoldGroup.position.y = lerpNum(
                    soldier.weaponHoldGroup.position.y,
                    1.345 + Math.sin(lift) * 0.09 + st.fireKick * 0.04,
                    holdAlpha
                );
                soldier.weaponHoldGroup.rotation.x = lerpNum(
                    soldier.weaponHoldGroup.rotation.x,
                    lift - st.fireKick * 0.38 + st.forePitch * 0.28,
                    holdAlpha
                );
                soldier.weaponHoldGroup.rotation.y = lerpNum(
                    soldier.weaponHoldGroup.rotation.y,
                    -0.05 + st.torsoYaw * 0.2 + st.foreYaw * 0.24,
                    holdAlpha
                );
            }

            const bobScale = (1.0 - (1.0 - IK_CONFIG.crouchBobScale) * st.crouchBlend) * st.moveBlend;
            const shoulderBobY = Math.sin(st.phase * 2.0) * IK_CONFIG.upperArmBobAmp * bobScale;
            const armAlpha = expAlpha(15.0, dt);

            const applyArm = (armPivot, sideSign) => {
                if (!armPivot) return;
                const rig = ensureArmRig(armPivot);
                const basePos = rig.baseShoulderPos;

                rig.shoulder.position.x = lerpNum(
                    rig.shoulder.position.x,
                    basePos.x - sideSign * IK_CONFIG.crouchRibHugOffset * st.crouchBlend,
                    armAlpha
                );
                rig.shoulder.position.y = lerpNum(rig.shoulder.position.y, basePos.y + shoulderBobY, armAlpha);
                rig.shoulder.position.z = basePos.z;

                const abductZ = sideSign * lerpNum(
                    IK_CONFIG.upperArmAbduction,
                    IK_CONFIG.crouchUpperArmAbduction,
                    st.crouchBlend
                );

                if (rig.upperArm) {
                    rig.upperArm.rotation.x = lerpNum(
                        rig.upperArm.rotation.x,
                        rig.baseUpperRot.x - st.aimPitch * IK_CONFIG.upperArmAimPitchWeight - st.fireKick * 0.18,
                        armAlpha
                    );
                    rig.upperArm.rotation.y = lerpNum(
                        rig.upperArm.rotation.y,
                        rig.baseUpperRot.y + st.torsoYaw * IK_CONFIG.upperArmTorsoYawWeight,
                        armAlpha
                    );
                    rig.upperArm.rotation.z = lerpNum(rig.upperArm.rotation.z, rig.baseUpperRot.z + abductZ, armAlpha);
                }

                if (rig.foreArm) {
                    rig.foreArm.rotation.x = lerpNum(
                        rig.foreArm.rotation.x,
                        rig.baseForeRot.x - st.aimPitch * IK_CONFIG.foreArmAimPitchWeight - st.fireKick * 0.26 + st.forePitch,
                        armAlpha
                    );
                    rig.foreArm.rotation.y = lerpNum(
                        rig.foreArm.rotation.y,
                        rig.baseForeRot.y + st.foreYaw * 0.7,
                        armAlpha
                    );
                }

                if (rig.wrist) {
                    rig.wrist.rotation.x = lerpNum(
                        rig.wrist.rotation.x,
                        rig.baseWristRot.x - st.forePitch * IK_CONFIG.wristCounterGain,
                        armAlpha
                    );
                    rig.wrist.rotation.y = lerpNum(
                        rig.wrist.rotation.y,
                        rig.baseWristRot.y - st.foreYaw * IK_CONFIG.wristCounterGain,
                        armAlpha
                    );
                }
            };

            applyArm(soldier.rightArmPivot, 1.0);
            applyArm(soldier.leftArmPivot, -1.0);
        }

        updateSoldier(soldier, deltaTime, ikContext) {
            const THREE = global.THREE;
            if (!THREE || !soldier || !soldier.alive || !soldier.rootGroup) return;

            const dt = clampNum(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const ctx = ikContext || {};
            const st = this._getState(soldier.id);

            const loc = this._classifyLocomotion(soldier, ctx);
            this._stepInertia(st, dt, loc);
            this._stepPelvisAndLegs(THREE, soldier, st, dt, loc);
            this._stepUpperBody(soldier, st, dt, ctx);
        }

        updateBatch(deltaTime, contexts) {
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') return;
            const soldiers = this.soldierManager.getAllSoldiers();
            if (!Array.isArray(soldiers)) return;

            const isMap = contexts && typeof contexts.get === 'function';
            const isArr = Array.isArray(contexts);

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || !s.alive) continue;

                let ctx = null;
                if (isMap) ctx = contexts.get(s.id) || null;
                else if (isArr) ctx = contexts.find((x) => x && (x.id === s.id || x.soldierId === s.id)) || null;

                this.updateSoldier(s, deltaTime, ctx);
            }
        }

        dispose() {
            for (let i = 0; i < this._unsubs.length; i = i + 1) {
                if (typeof this._unsubs[i] === 'function') this._unsubs[i]();
            }
            this._unsubs = [];
            this._states.clear();
            this.initialized = false;
        }
    }

    const ikInstance = new EnemyUpperLowerIKSystem();
    const moduleExport = {
        EnemyUpperLowerIKClass: EnemyUpperLowerIKSystem,
        instance: ikInstance,
        UPPER_LOWER_IK_CONFIG: IK_CONFIG
    };

    TacticalWarfare.EnemyUpperLowerIK = ikInstance;
    TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);

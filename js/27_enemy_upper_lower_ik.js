(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('27_enemy_upper_lower_ik.js requires 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;

    const DEG2RAD = Math.PI / 180.0;

    // 右手系座標（Y 向上、-Z 向前）：
    // 大腿向前伸出（朝 -Z）使用負 X 旋轉；膝蓋伸展前推減少後勾正 X 角度
    const IK_CONFIG = Object.freeze({
        maxTorsoYaw: 0.68,
        maxHeadYaw: 0.48,
        minAimPitch: -0.58,
        maxAimPitch: 0.58,
        torsoAimPitchRatio: 0.16,
        headAimPitchRatio: 0.55,
        aimSmoothRate: 14.0,

        standingShoulderY: 1.345,
        crouchShoulderY: 1.05,
        upperArmAimPitchWeight: 0.28,
        upperArmTorsoYawWeight: 0.14,
        upperArmAbduction: 0.06,
        crouchUpperArmAbduction: 0.03,
        crouchRibHugOffset: 0.035,
        upperArmBobAmp: 0.014,
        crouchBobScale: 0.35,

        foreArmAimPitchWeight: 0.22,
        foreArmSpringStiffness: 64.0,
        foreArmSpringDamping: 15.0,
        foreArmAccelPitchGain: 0.024,
        foreArmAccelYawGain: 0.024,
        foreArmRecoilGain: 0.16,
        wristCounterGain: 0.35,

        // 下半身骨盆基準
        baseLowPelvisY: -0.02,
        crouchPelvisY: -0.14,
        slidePelvisY: -0.17,
        pelvisBobAmp: 0.016,
        pelvisSwayXAmp: 0.015,
        pelvisYawAmp: 0.055,
        pelvisRollAmp: 0.022,

        torsoForwardLeanRad: -20.0 * DEG2RAD,
        idleForwardLeanRad: -18.0 * DEG2RAD,
        forwardLeanPitch: -0.04,
        crouchSpineStraightness: 0.5,
        backwardLeanPitch: 0.05,
        backwardArchPitch: 0.03,
        headUpTilt: 0.04,
        backwardCadenceMult: 1.05,
        backwardStrideScale: 0.75,
        crouchStrideScale: 0.80,
        crabCadenceMult: 1.05,
        crabSideSwing: 0.14,
        crabCounterTorsoGain: 0.85,

        // 向前伸腿基準角度（-Z 方向為前）
        // hip 前抬為負值，knee 減少後勾讓腿向前伸直/前推
        thighForwardBaseRad: -48.0 * DEG2RAD,   // 靜止/待機也帶有明顯前伸感
        thighMoveReachRad: -26.0 * DEG2RAD,   // 移動時額外向前伸出的幅度
        thighSwingAmpRad: 22.0 * DEG2RAD,     // 前後擺動幅度
        kneeBaseRad: 12.0 * DEG2RAD,          // 基礎微屈，不往後勾死
        kneeExtendReductionRad: 10.0 * DEG2RAD, // 向前伸腿時減少後勾，讓腿往前伸出
        ankleBaseRad: 6.0 * DEG2RAD,

        kneeLocalY: -0.365,
        ankleLocalY: -0.345,
        crouchHipDelta: -14.0 * DEG2RAD,
        crouchKneeDelta: 18.0 * DEG2RAD,
        crouchAnkleDelta: -4.0 * DEG2RAD,

        crabSideSwing: 0.14,
        shinSwingShareOfThigh: 0.35,

        fireKickImpulse: 0.12,
        fireKickDecay: 20.0,
        flinchDecay: 15.0,
        flinchPitchCap: 0.18,
        flinchYawCap: 0.15,
        flinchRollCap: 0.12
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

    function smoothstep01(edge0, edge1, x) {
        const span = edge1 - edge0;
        if (Math.abs(span) < 1e-6) return x >= edge1 ? 1.0 : 0.0;
        const n = clampNum((x - edge0) / span, 0.0, 1.0);
        return n * n * (3.0 - 2.0 * n);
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
            legPivot.remove(child);
            hipGroup.add(child);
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
            st.fireKick = clampNum(st.fireKick + IK_CONFIG.fireKickImpulse, 0.0, 0.35);
            st.foreVelPitch = clampNum(st.foreVelPitch + 1.2, -3.0, 3.0);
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
                -0.14,
                0.14
            );
            const targetForeYaw = clampNum(
                -st.accelX * IK_CONFIG.foreArmAccelYawGain,
                -0.14,
                0.14
            );

            const fPitch = (targetForePitch - st.forePitch) * IK_CONFIG.foreArmSpringStiffness
                - st.foreVelPitch * IK_CONFIG.foreArmSpringDamping;
            const fYaw = (targetForeYaw - st.foreYaw) * IK_CONFIG.foreArmSpringStiffness
                - st.foreVelYaw * IK_CONFIG.foreArmSpringDamping;

            st.foreVelPitch = clampNum(st.foreVelPitch + fPitch * safeDt, -3.5, 3.5);
            st.foreVelYaw = clampNum(st.foreVelYaw + fYaw * safeDt, -3.5, 3.5);

            st.forePitch = clampNum(st.forePitch + st.foreVelPitch * safeDt, -0.15, 0.15);
            st.foreYaw = clampNum(st.foreYaw + st.foreVelYaw * safeDt, -0.15, 0.15);
        }

        _stepPelvisAndLegs(THREE, soldier, st, dt, loc) {
            const blendAlpha = expAlpha(12.0, dt);
            const fastAlpha = expAlpha(14.0, dt);

            st.moveBlend = lerpNum(st.moveBlend, loc.isMoving ? 1.0 : 0.0, blendAlpha);
            st.crouchBlend = lerpNum(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, blendAlpha);
            st.slideBlend = lerpNum(st.slideBlend, loc.isSliding ? 1.0 : 0.0, fastAlpha);
            st.forwardBlend = lerpNum(st.forwardBlend, loc.isForward ? 1.0 : 0.0, blendAlpha);
            st.backwardBlend = lerpNum(st.backwardBlend, loc.isBackward ? 1.0 : 0.0, blendAlpha);
            st.crabBlend = lerpNum(st.crabBlend, loc.isCrab ? 1.0 : 0.0, blendAlpha);

            st.idleBreathPhase += dt * 1.8;
            const idleWave = Math.sin(st.idleBreathPhase) * (1.0 - 0.7 * st.moveBlend);

            const speedNorm = clampNum(loc.speed / 3.8, 0.0, 1.35);
            let cadence = 3.0 + speedNorm * 3.0;
            if (loc.isBackward) cadence *= IK_CONFIG.backwardCadenceMult;
            else if (loc.isCrab) cadence *= IK_CONFIG.crabCadenceMult;
            else if (loc.isCrouching) cadence *= 0.90;

            if (loc.isMoving && st.moveBlend > 0.01) {
                st.phase += cadence * dt * (0.5 + 0.5 * st.moveBlend);
            }

            const leftGait = sampleGaitCycle(st.phase);
            const rightGait = sampleGaitCycle(st.phase + Math.PI);

            const lowStanceDrop = IK_CONFIG.baseLowPelvisY * (1.0 - 0.35 * st.crouchBlend);
            const crouchDrop = IK_CONFIG.crouchPelvisY * st.crouchBlend;
            const slideDrop = IK_CONFIG.slidePelvisY * st.slideBlend;

            const bobScale = (1.0 - (1.0 - IK_CONFIG.crouchBobScale) * st.crouchBlend) * (0.3 + 0.7 * st.moveBlend);
            const pelvisBobY = -Math.abs(Math.sin(st.phase)) * IK_CONFIG.pelvisBobAmp * bobScale
                + idleWave * 0.004;
            const pelvisSwayX = Math.sin(st.phase) * IK_CONFIG.pelvisSwayXAmp * st.moveBlend
                + idleWave * 0.004;
            const pelvisYaw = Math.sin(st.phase) * IK_CONFIG.pelvisYawAmp * st.moveBlend
                + idleWave * 0.008;
            const pelvisRoll = -Math.cos(st.phase) * IK_CONFIG.pelvisRollAmp * st.moveBlend;

            const strideScale = loc.isBackward
                ? IK_CONFIG.backwardStrideScale
                : (loc.isCrouching ? IK_CONFIG.crouchStrideScale : 1.0);
            const swingAmp = IK_CONFIG.thighSwingAmpRad * (0.75 + 0.35 * speedNorm) * strideScale * st.moveBlend;
            const legAlpha = expAlpha(18.0, dt);

            // 向前伸出的基礎髖角與膝角（-Z 為前，負 X 為往前抬）
            const baseHip = IK_CONFIG.thighForwardBaseRad
                + IK_CONFIG.thighMoveReachRad * st.moveBlend
                + IK_CONFIG.crouchHipDelta * st.crouchBlend;
            const baseKnee = IK_CONFIG.kneeBaseRad + IK_CONFIG.crouchKneeDelta * st.crouchBlend;
            const baseAnkle = IK_CONFIG.ankleBaseRad + IK_CONFIG.crouchAnkleDelta * st.crouchBlend;

            const applyLeg = (legPivot, gait, sideSign, name) => {
                if (!legPivot) return;
                const rig = ensureLegRig(THREE, legPivot, name);

                // forwardFactor >= 0 代表這條腿正在往前伸出（-Z 方向）
                const forwardFactor = clampNum(
                    gait.swingArc * 0.75 + gait.heelStrike * 0.55 - gait.toePush * 0.35,
                    -0.5,
                    1.2
                );

                let hipPitch = baseHip - Math.max(0.0, forwardFactor) * swingAmp;
                let kneePitch = baseKnee - Math.max(0.0, forwardFactor) * IK_CONFIG.kneeExtendReductionRad;
                let anklePitch = baseAnkle + forwardFactor * 0.08;
                let rollZ = 0.0;

                if (loc.isCrab && st.crabBlend > 0.05) {
                    const rightDir = loc.rightSpeed >= 0.0 ? 1.0 : -1.0;
                    const lead = gait.swingArc;
                    const follow = gait.footRoll + gait.toePush * 0.5;

                    if (rightDir > 0.0) {
                        rollZ = sideSign > 0.0
                            ? -IK_CONFIG.crabSideSwing * lead * st.crabBlend
                            : -IK_CONFIG.crabSideSwing * 0.55 * follow * st.crabBlend;
                    } else {
                        rollZ = sideSign < 0.0
                            ? IK_CONFIG.crabSideSwing * lead * st.crabBlend
                            : IK_CONFIG.crabSideSwing * 0.55 * follow * st.crabBlend;
                    }

                    hipPitch = baseHip - (lead * 0.65 + 0.35) * swingAmp * 0.8;
                    kneePitch = baseKnee - lead * IK_CONFIG.kneeExtendReductionRad * 0.7;
                } else if (loc.isBackward && st.backwardBlend > 0.05) {
                    const backLift = gait.isStance ? 0.0 : gait.swingArc * swingAmp * 0.65;
                    hipPitch = baseHip + backLift * 0.6 - gait.rearProbe * 0.1;
                    kneePitch = baseKnee + gait.rearProbe * 0.12;
                }

                legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, legAlpha);
                legPivot.rotation.z = lerpNum(legPivot.rotation.z, rollZ, legAlpha);

                if (rig.hip) {
                    rig.hip.rotation.x = lerpNum(rig.hip.rotation.x, hipPitch, legAlpha);
                }
                if (rig.knee) {
                    rig.knee.rotation.x = lerpNum(rig.knee.rotation.x, kneePitch, legAlpha);
                }
                if (rig.ankle) {
                    rig.ankle.rotation.x = lerpNum(rig.ankle.rotation.x, anklePitch, legAlpha);
                }
            };

            applyLeg(soldier.leftLegPivot, leftGait, -1.0, 'LeftLeg');
            applyLeg(soldier.rightLegPivot, rightGait, 1.0, 'RightLeg');

            if (soldier.bodyPivot) {
                soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, pelvisSwayX, fastAlpha);
                soldier.bodyPivot.position.y = lerpNum(
                    soldier.bodyPivot.position.y,
                    lowStanceDrop + crouchDrop + slideDrop + pelvisBobY,
                    fastAlpha
                );
                soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, 0.0, fastAlpha);

                const crabPelvisYaw = loc.isCrab ? clampNum(loc.rightSpeed * 0.14, -0.2, 0.2) * st.crabBlend : 0.0;
                soldier.bodyPivot.rotation.y = lerpNum(soldier.bodyPivot.rotation.y, pelvisYaw + crabPelvisYaw, blendAlpha);
                soldier.bodyPivot.rotation.z = lerpNum(soldier.bodyPivot.rotation.z, pelvisRoll + st.flinchRoll * 0.25, blendAlpha);
            }
        }

        _stepUpperBody() {
            // 依需求：上半身保持不動 / 不改寫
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

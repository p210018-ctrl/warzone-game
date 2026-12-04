(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('27_enemy_upper_lower_ik.js requires 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;

    const DEG2RAD = Math.PI / 180.0;

    // 幾何說明：
    // - 保留原本關節與側張/外扭基準與跨度幅度
    // - 透過專用函式縮小步伐交替間隔，讓左右腳節奏更緊湊
    const IK_CONFIG = Object.freeze({
        standingShoulderY: 1.24,
        crouchShoulderY: 1.02,

        baseLowPelvisY: -0.05,
        crouchPelvisY: -0.22,
        slidePelvisY: -0.25,
        pelvisBobAmp: 0.042,
        pelvisSwayXAmp: 0.028,
        pelvisPushZAmp: 0.036,
        pelvisYawAmp: 0.115,
        pelvisRollAmp: 0.055,

        // 上半身傾斜角度（rad）
        torsoForwardLeanBaseRad: -10.0 * DEG2RAD,
        torsoForwardLeanMoveRad: -11.5 * DEG2RAD,

        // 雙腿相隔 30° 基礎（單側 15°）＋ 各自向外扭轉 5°（左腿逆時針 +5°、右腿順時針 -5°）
        legSpreadHalfAngleRad: 15.0 * DEG2RAD,
        legTwistOutRad: 5.0 * DEG2RAD,

        // 縮小步伐間隔的步頻設定（保留原有跨度參數）
        cadenceBase: 3.10,
        cadenceSpeedGain: 1.85,
        crouchCadenceMult: 0.94,
        backwardCadenceMult: 0.96,
        backwardStrideScale: 0.80,
        crouchStrideScale: 0.88,
        crabCadenceMult: 0.98,
        crabSideSwing: 0.24,

        // 保留既有大腿前後蹬/抬幅度
        thighBaseRad: 64.0 * DEG2RAD,
        thighMoveBiasRad: 6.0 * DEG2RAD,
        thighPushBackRad: 68.0 * DEG2RAD,
        thighSwingAmpRad: 66.0 * DEG2RAD,

        // 保留既有小腿收折與伸展幅度
        kneeAngleRad: -50.0 * DEG2RAD,
        kneePushExtendRad: 32.0 * DEG2RAD,
        kneeSwingAddRad: -54.0 * DEG2RAD,

        ankleBaseRad: 42.0 * DEG2RAD,
        crouchHipDelta: 8.0 * DEG2RAD,
        crouchKneeDelta: -4.0 * DEG2RAD,
        crouchAnkleDelta: -3.0 * DEG2RAD,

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

    /**
     * 專用函式：縮短步伐交替間隔（提高步頻與起步銜接效率，不改動腿部跨度）
     */
    function computeCompactStepDelta(st, dt, loc) {
        if (!st || !loc || !loc.isMoving || st.moveBlend <= 0.01) {
            return 0.0;
        }

        const speedNorm = clampNum(loc.speed / 3.4, 0.65, 1.45);
        let cadence = IK_CONFIG.cadenceBase + speedNorm * IK_CONFIG.cadenceSpeedGain;

        if (loc.isBackward) {
            cadence *= IK_CONFIG.backwardCadenceMult;
        } else if (loc.isCrab) {
            cadence *= IK_CONFIG.crabCadenceMult;
        } else if (loc.isCrouching) {
            cadence *= IK_CONFIG.crouchCadenceMult;
        }

        // 起步時更快進入緊湊步頻，減少停頓空檔
        const briskEntryFactor = 0.96 + 0.04 * st.moveBlend;
        return cadence * dt * briskEntryFactor;
    }

    function ensureSegmentedLegRig(soldier, sidePrefix) {
        if (!soldier) {
            return { thigh: null, shin: null };
        }
        if (sidePrefix === 'Left') {
            return {
                thigh: soldier.leftThighGroup || soldier.leftLegPivot || null,
                shin: soldier.leftShinGroup || soldier.leftKneePivot || null
            };
        }
        return {
            thigh: soldier.rightThighGroup || soldier.rightLegPivot || null,
            shin: soldier.rightShinGroup || soldier.rightKneePivot || null
        };
    }

    function sampleGaitCycle(phase) {
        const twoPi = Math.PI * 2.0;
        const u = (((phase / twoPi) % 1.0) + 1.0) % 1.0;

        const isStance = u < 0.5;
        const stanceT = isStance ? u * 2.0 : 1.0;
        const swingT = !isStance ? (u - 0.5) * 2.0 : 0.0;

        const heelStrike = 1.0 - smoothstep01(0.0, 0.05, stanceT);
        const footRoll = smoothstep01(0.0, 0.18, stanceT) * (1.0 - smoothstep01(0.78, 0.95, stanceT));
        const toePush = smoothstep01(0.0, 0.95, stanceT);

        const tightenedSwing = smoothstep01(0.0, 0.96, swingT);
        const swingArc = Math.pow(Math.sin(tightenedSwing * Math.PI), 0.72);
        const rearProbe = smoothstep01(0.0, 0.95, swingT);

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
                    flinchPitch: 0.0,
                    flinchYaw: 0.0,
                    flinchRoll: 0.0
                };
                this._states.set(id, st);
            }
            return st;
        }

        triggerEnemyFireKick() {}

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

        _stepInertia(st, dt) {
            const safeDt = Math.max(0.006, dt);
            const flinchExp = Math.exp(-IK_CONFIG.flinchDecay * safeDt);
            st.flinchPitch *= flinchExp;
            st.flinchYaw *= flinchExp;
            st.flinchRoll *= flinchExp;
        }

        _stepPelvisAndLegs(THREE, soldier, st, dt, loc) {
            const blendAlpha = expAlpha(18.0, dt);
            const fastAlpha = expAlpha(20.0, dt);

            st.moveBlend = lerpNum(st.moveBlend, loc.isMoving ? 1.0 : 0.0, blendAlpha);
            st.crouchBlend = lerpNum(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, blendAlpha);
            st.slideBlend = lerpNum(st.slideBlend, loc.isSliding ? 1.0 : 0.0, fastAlpha);
            st.forwardBlend = lerpNum(st.forwardBlend, loc.isForward ? 1.0 : 0.0, blendAlpha);
            st.backwardBlend = lerpNum(st.backwardBlend, loc.isBackward ? 1.0 : 0.0, blendAlpha);
            st.crabBlend = lerpNum(st.crabBlend, loc.isCrab ? 1.0 : 0.0, blendAlpha);

            st.idleBreathPhase += dt * 1.4;
            const idleWave = Math.sin(st.idleBreathPhase) * (1.0 - 0.7 * st.moveBlend);

            st.phase += computeCompactStepDelta(st, dt, loc);

            const leftGait = sampleGaitCycle(st.phase);
            const rightGait = sampleGaitCycle(st.phase + Math.PI);

            const lowStanceDrop = IK_CONFIG.baseLowPelvisY * (1.0 - 0.35 * st.crouchBlend);
            const crouchDrop = IK_CONFIG.crouchPelvisY * st.crouchBlend;
            const slideDrop = IK_CONFIG.slidePelvisY * st.slideBlend;

            const bobScale = (1.0 - 0.45 * st.crouchBlend) * (0.25 + 0.75 * st.moveBlend);
            const runBounce = Math.abs(Math.sin(st.phase));
            const pelvisBobY = runBounce * IK_CONFIG.pelvisBobAmp * bobScale;
            const pelvisSwayX = -Math.sin(st.phase) * IK_CONFIG.pelvisSwayXAmp * st.moveBlend;
            const pelvisPushZ = -runBounce * IK_CONFIG.pelvisPushZAmp * st.moveBlend;
            const pelvisYaw = -Math.sin(st.phase) * IK_CONFIG.pelvisYawAmp * st.moveBlend;
            const pelvisRoll = Math.cos(st.phase) * IK_CONFIG.pelvisRollAmp * st.moveBlend;

            // 加快左右腳關節銜接速度，縮短換腳間隔感
            const legAlpha = expAlpha(26.0, dt);

            const baseThigh = IK_CONFIG.thighBaseRad
                + IK_CONFIG.thighMoveBiasRad * st.moveBlend
                + IK_CONFIG.crouchHipDelta * st.crouchBlend;

            const baseKnee = IK_CONFIG.kneeAngleRad + IK_CONFIG.crouchKneeDelta * st.crouchBlend;

            const applySegmentedLeg = (legPivot, sidePrefix, gait, _phaseOffset, sideSign) => {
                if (!legPivot) return;
                const seg = ensureSegmentedLegRig(soldier, sidePrefix);

                const stanceDrive = gait.isStance ? (gait.toePush * 0.88 + gait.footRoll * 0.12) : 0.0;
                const swingLift = !gait.isStance ? gait.swingArc : 0.0;

                let thighRotX = baseThigh
                    - stanceDrive * IK_CONFIG.thighPushBackRad * st.moveBlend
                    + swingLift * IK_CONFIG.thighSwingAmpRad * st.moveBlend;

                let shinRotX = baseKnee
                    + stanceDrive * IK_CONFIG.kneePushExtendRad * 0.75 * st.moveBlend
                    + swingLift * IK_CONFIG.kneeSwingAddRad * st.moveBlend;

                // 左腿（sideSign = -1）側張 -15°；右腿（sideSign = +1）側張 +15°
                let spreadRollZ = sideSign * IK_CONFIG.legSpreadHalfAngleRad;

                // 左腿（sideSign = -1）逆時針外扭 +5°；右腿（sideSign = +1）順時針外扭 -5°
                const outwardTwistY = -sideSign * IK_CONFIG.legTwistOutRad;

                if (loc.isCrab && st.crabBlend > 0.05) {
                    const rightDir = loc.rightSpeed >= 0.0 ? 1.0 : -1.0;
                    const lead = gait.swingArc;
                    const follow = gait.footRoll + gait.toePush * 0.5;
                    if (rightDir > 0.0) {
                        spreadRollZ -= sideSign > 0.0
                            ? IK_CONFIG.crabSideSwing * lead * st.crabBlend
                            : IK_CONFIG.crabSideSwing * 0.55 * follow * st.crabBlend;
                    } else {
                        spreadRollZ += sideSign < 0.0
                            ? IK_CONFIG.crabSideSwing * lead * st.crabBlend
                            : IK_CONFIG.crabSideSwing * 0.55 * follow * st.crabBlend;
                    }
                } else if (loc.isBackward && st.backwardBlend > 0.05) {
                    thighRotX = baseThigh
                        + swingLift * IK_CONFIG.thighSwingAmpRad * 0.65 * st.moveBlend
                        - gait.rearProbe * IK_CONFIG.thighPushBackRad * 0.55 * st.moveBlend;
                    shinRotX = baseKnee - swingLift * IK_CONFIG.kneeSwingAddRad * 0.75 * st.moveBlend;
                }

                legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, legAlpha);
                legPivot.rotation.z = lerpNum(legPivot.rotation.z, spreadRollZ, legAlpha);

                if (seg.thigh) {
                    seg.thigh.rotation.x = lerpNum(seg.thigh.rotation.x, clampNum(thighRotX, 0.05, 2.25), legAlpha);
                    seg.thigh.rotation.y = lerpNum(seg.thigh.rotation.y, outwardTwistY, legAlpha);
                }
                if (seg.shin) {
                    seg.shin.rotation.x = lerpNum(seg.shin.rotation.x, clampNum(shinRotX, -2.30, -0.05), legAlpha);
                    seg.shin.rotation.y = lerpNum(seg.shin.rotation.y, outwardTwistY * 0.35, legAlpha);
                }
            };

            applySegmentedLeg(soldier.leftLegPivot, 'Left', leftGait, 0.0, -1.0);
            applySegmentedLeg(soldier.rightLegPivot, 'Right', rightGait, Math.PI, 1.0);

            if (soldier.bodyPivot) {
                const targetBodyY = clampNum(lowStanceDrop + crouchDrop + slideDrop + pelvisBobY, -0.32, 0.05);
                const targetLeanX = IK_CONFIG.torsoForwardLeanBaseRad
                    + IK_CONFIG.torsoForwardLeanMoveRad * st.moveBlend
                    + st.flinchPitch * 0.25;

                soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, pelvisSwayX + idleWave * 0.002, fastAlpha);
                soldier.bodyPivot.position.y = lerpNum(soldier.bodyPivot.position.y, targetBodyY, fastAlpha);
                soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, pelvisPushZ, fastAlpha);

                soldier.bodyPivot.rotation.x = lerpNum(soldier.bodyPivot.rotation.x, clampNum(targetLeanX, -0.45, 0.2), blendAlpha);

                const crabPelvisYaw = loc.isCrab ? clampNum(-loc.rightSpeed * 0.14, -0.2, 0.2) * st.crabBlend : 0.0;
                soldier.bodyPivot.rotation.y = lerpNum(soldier.bodyPivot.rotation.y, pelvisYaw + crabPelvisYaw, blendAlpha);
                soldier.bodyPivot.rotation.z = lerpNum(soldier.bodyPivot.rotation.z, pelvisRoll + st.flinchRoll * 0.25, blendAlpha);
            }
        }

        _stepUpperBody() {}

        updateSoldier(soldier, deltaTime, ikContext) {
            const THREE = global.THREE;
            if (!THREE || !soldier || !soldier.alive || !soldier.rootGroup) return;

            const dt = clampNum(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const ctx = ikContext || {};
            const st = this._getState(soldier.id);

            const loc = this._classifyLocomotion(soldier, ctx);
            this._stepInertia(st, dt);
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

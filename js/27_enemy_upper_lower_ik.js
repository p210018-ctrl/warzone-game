(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('27_enemy_upper_lower_ik.js requires 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;

    const DEG2RAD = Math.PI / 180.0;

    const IK_CONFIG = Object.freeze({
        standingShoulderY: 1.345,
        crouchShoulderY: 1.05,

        baseLowPelvisY: -0.01,
        crouchPelvisY: -0.12,
        slidePelvisY: -0.15,
        pelvisBobAmp: 0.010,
        pelvisSwayXAmp: 0.012,
        pelvisYawAmp: 0.045,
        pelvisRollAmp: 0.018,

        backwardCadenceMult: 1.05,
        backwardStrideScale: 0.75,
        crouchStrideScale: 0.80,
        crabCadenceMult: 1.05,
        crabSideSwing: 0.12,

        // 腿部關節角度（右手系：X 負值前抬、正值後擺；膝蓋彎曲為正值）
        thighBaseRad: -12.0 * DEG2RAD,
        thighMoveBiasRad: -10.0 * DEG2RAD,
        thighSwingAmpRad: 26.0 * DEG2RAD,
        kneeBaseRad: 18.0 * DEG2RAD,
        kneeSwingAddRad: 16.0 * DEG2RAD,
        ankleBaseRad: 4.0 * DEG2RAD,

        kneeLocalY: -0.365,
        ankleLocalY: -0.345,
        crouchHipDelta: -10.0 * DEG2RAD,
        crouchKneeDelta: 16.0 * DEG2RAD,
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
            let cadence = 3.2 + speedNorm * 2.8;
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

            const bobScale = (1.0 - 0.5 * st.crouchBlend) * (0.25 + 0.75 * st.moveBlend);
            const pelvisBobY = -Math.abs(Math.sin(st.phase)) * IK_CONFIG.pelvisBobAmp * bobScale;
            const pelvisSwayX = Math.sin(st.phase) * IK_CONFIG.pelvisSwayXAmp * st.moveBlend;
            const pelvisYaw = Math.sin(st.phase) * IK_CONFIG.pelvisYawAmp * st.moveBlend;
            const pelvisRoll = -Math.cos(st.phase) * IK_CONFIG.pelvisRollAmp * st.moveBlend;

            const strideScale = loc.isBackward
                ? IK_CONFIG.backwardStrideScale
                : (loc.isCrouching ? IK_CONFIG.crouchStrideScale : 1.0);
            const swingAmp = IK_CONFIG.thighSwingAmpRad * (0.75 + 0.35 * speedNorm) * strideScale * st.moveBlend;
            const legAlpha = expAlpha(18.0, dt);

            const baseHip = IK_CONFIG.thighBaseRad
                + IK_CONFIG.thighMoveBiasRad * st.moveBlend
                + IK_CONFIG.crouchHipDelta * st.crouchBlend;
            const baseKnee = IK_CONFIG.kneeBaseRad + IK_CONFIG.crouchKneeDelta * st.crouchBlend;
            const baseAnkle = IK_CONFIG.ankleBaseRad + IK_CONFIG.crouchAnkleDelta * st.crouchBlend;

            const applyLeg = (legPivot, gait, phaseOffset, sideSign, name) => {
                if (!legPivot) return;
                const rig = ensureLegRig(THREE, legPivot, name);

                // 正弦擺動：往前抬（-Z）為負 X，往後擺（+Z）為正 X
                const swingSin = Math.sin(st.phase + phaseOffset) * st.moveBlend;
                let hipPitch = baseHip - swingSin * swingAmp;
                let kneePitch = baseKnee + Math.max(0.0, -swingSin) * IK_CONFIG.kneeSwingAddRad * st.moveBlend;
                let anklePitch = baseAnkle + swingSin * 0.08;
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
                } else if (loc.isBackward && st.backwardBlend > 0.05) {
                    hipPitch = baseHip + swingSin * swingAmp * 0.7 - gait.rearProbe * 0.08;
                    kneePitch = baseKnee + gait.swingArc * 0.14;
                }

                legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, legAlpha);
                legPivot.rotation.z = lerpNum(legPivot.rotation.z, rollZ, legAlpha);

                if (rig.hip) {
                    rig.hip.rotation.x = lerpNum(rig.hip.rotation.x, clampNum(hipPitch, -1.25, 0.75), legAlpha);
                }
                if (rig.knee) {
                    rig.knee.rotation.x = lerpNum(rig.knee.rotation.x, clampNum(kneePitch, 0.0, 1.35), legAlpha);
                }
                if (rig.ankle) {
                    rig.ankle.rotation.x = lerpNum(rig.ankle.rotation.x, clampNum(anklePitch, -0.5, 0.6), legAlpha);
                }
            };

            applyLeg(soldier.leftLegPivot, leftGait, 0.0, -1.0, 'LeftLeg');
            applyLeg(soldier.rightLegPivot, rightGait, Math.PI, 1.0, 'RightLeg');

            if (soldier.bodyPivot) {
                const targetBodyY = clampNum(lowStanceDrop + crouchDrop + slideDrop + pelvisBobY, -0.25, 0.02);
                soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, pelvisSwayX + idleWave * 0.002, fastAlpha);
                soldier.bodyPivot.position.y = lerpNum(soldier.bodyPivot.position.y, targetBodyY, fastAlpha);
                soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, 0.0, fastAlpha);

                const crabPelvisYaw = loc.isCrab ? clampNum(loc.rightSpeed * 0.14, -0.2, 0.2) * st.crabBlend : 0.0;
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

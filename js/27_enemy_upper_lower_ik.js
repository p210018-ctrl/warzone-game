(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('27_enemy_upper_lower_ik.js must load after 01_event_bus_state.js');
    }

    const IK_CONFIG = Object.freeze({
        // 移動節奏與螃蟹拼步（跨一步、併一步）
        baseStepFreq: 7.4,
        crabStepFreq: 8.6,
        crabMinLateralSpeed: 0.28,
        crabLateralToForwardRatio: 0.42,
        crabLeadStepOutRollRad: 0.42,
        crabTrailCloseRollRad: 0.30,
        crabStepLiftThighRad: -0.58,
        crabStepLiftKneeRad: 0.88,
        crabStepPitchBiasRad: -0.14,
        crabForwardSwingScale: 0.28,
        crabPelvisSwayAmp: 0.085,
        crabPelvisBobAmp: 0.052,

        // 前進 / 奔跑
        forwardThighSwingRad: 0.56,
        forwardKneeFlexMaxRad: 0.92,
        forwardPelvisBobAmp: 0.042,
        forwardPelvisPitchRad: 0.14,

        // 蹲姿 / 滑鏟
        crouchPelvisDrop: 0.30,
        crouchThighBiasRad: -0.52,
        crouchKneeBiasRad: 0.94,
        slidePelvisDrop: 0.52,
        slidePelvisPitchRad: -0.42,

        // 上半身瞄準與後座力 / 受擊慣性
        aimYawClampRad: 0.55,
        aimPitchClampRad: 0.48,
        fireKickPitchRad: 0.14,
        fireKickRollRad: 0.05,
        hitFlinchPitchRad: 0.24,
        hitFlinchYawRad: 0.22,
        hitFlinchRollRad: 0.16,
        inertiaRecoverRate: 11.5,

        // 關節基礎偏移
        hipBaseSpreadRad: (15 * Math.PI) / 180
    });

    function clampNum(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerpNum(a, b, t) {
        return a + (b - a) * t;
    }

    function smoothstep01(edge0, edge1, x) {
        const t = clampNum((x - edge0) / Math.max(1e-5, edge1 - edge0), 0.0, 1.0);
        return t * t * (3.0 - 2.0 * t);
    }

    function normalizeAngleRad(angle) {
        let a = angle;
        while (a > Math.PI) a -= Math.PI * 2.0;
        while (a < -Math.PI) a += Math.PI * 2.0;
        return a;
    }

    function computeCrabShuffleMotion(phase, rightSpeed, forwardSpeed, baseThigh, baseKnee, sideSign) {
        const twoPi = Math.PI * 2.0;
        const cycleU = (((phase / twoPi) % 1.0) + 1.0) % 1.0;
        const effectiveRightSpeed = Math.abs(rightSpeed) > 1e-4 ? rightSpeed : 1.0;
        const rightDir = effectiveRightSpeed >= 0.0 ? 1.0 : -1.0;

        // 0.0 ~ 0.5：前導腳往移動方向跨出
        // 0.5 ~ 1.0：後隨腳抬起並往移動方向併攏
        const isLeadingStepPhase = cycleU < 0.5;
        const stepProgress = isLeadingStepPhase ? (cycleU / 0.5) : ((cycleU - 0.5) / 0.5);

        const leadStepArc = isLeadingStepPhase
            ? Math.sin(smoothstep01(0.0, 1.0, stepProgress) * Math.PI)
            : 0.0;
        const leadOutFactor = isLeadingStepPhase
            ? smoothstep01(0.05, 0.90, stepProgress)
            : (1.0 - smoothstep01(0.15, 0.95, stepProgress));

        const trailCloseArc = !isLeadingStepPhase
            ? Math.sin(smoothstep01(0.0, 1.0, stepProgress) * Math.PI)
            : 0.0;
        const trailCloseFactor = !isLeadingStepPhase
            ? smoothstep01(0.05, 0.90, stepProgress)
            : (1.0 - smoothstep01(0.0, 0.35, stepProgress)) * 0.25;

        const isRightLeg = sideSign > 0.0;
        const isLeadingLeg = (rightDir > 0.0 && isRightLeg) || (rightDir < 0.0 && !isRightLeg);

        let spreadDeltaRollZ = 0.0;
        let stepLift = 0.0;
        let stepDirSign = 1.0;

        if (isLeadingLeg) {
            // 修正：前導腳往移動方向外跨應為 +rightDir
            spreadDeltaRollZ = rightDir * IK_CONFIG.crabLeadStepOutRollRad * leadOutFactor;
            stepLift = leadStepArc;
            stepDirSign = 1.0;
        } else {
            // 後隨腳在後半拍往移動方向併攏（同樣是 +rightDir）
            spreadDeltaRollZ = rightDir * IK_CONFIG.crabTrailCloseRollRad * trailCloseFactor;
            stepLift = trailCloseArc * 0.95;
            stepDirSign = -1.0;
        }

        const fwdBias = clampNum(forwardSpeed * 0.08, -0.15, 0.15) * IK_CONFIG.crabForwardSwingScale * stepDirSign;

        const thighRotX = baseThigh
            + IK_CONFIG.crabStepPitchBiasRad * (1.0 - stepLift * 0.5)
            + fwdBias
            + IK_CONFIG.crabStepLiftThighRad * stepLift;

        const shinRotX = baseKnee
            + IK_CONFIG.crabStepLiftKneeRad * stepLift;

        const pelvisSwayX = rightDir * IK_CONFIG.crabPelvisSwayAmp * (
            leadOutFactor * 0.65 + trailCloseArc * 0.35
        );
        const pelvisBobY = IK_CONFIG.crabPelvisBobAmp * Math.max(leadStepArc, trailCloseArc);
        const pelvisRollZ = -rightDir * 0.07 * (leadStepArc - trailCloseArc * 0.75);

        return {
            spreadDeltaRollZ: spreadDeltaRollZ,
            thighRotX: thighRotX,
            shinRotX: shinRotX,
            pelvisSwayX: pelvisSwayX,
            pelvisBobY: pelvisBobY,
            pelvisRollZ: pelvisRollZ
        };
    }

    function applySegmentedLeg(leg, thighRotX, shinRotX, spreadDeltaRollZ, sideSign) {
        if (!leg) return;
        const baseSpread = sideSign * IK_CONFIG.hipBaseSpreadRad;
        const totalRollZ = clampNum(baseSpread + spreadDeltaRollZ, -0.85, 0.85);

        if (leg.hipPivot) {
            leg.hipPivot.rotation.x = clampNum(thighRotX, -1.45, 1.15);
            leg.hipPivot.rotation.z = totalRollZ;
        } else if (leg.thigh) {
            leg.thigh.rotation.x = clampNum(thighRotX, -1.45, 1.15);
            leg.thigh.rotation.z = totalRollZ;
        }

        if (leg.kneePivot) {
            leg.kneePivot.rotation.x = clampNum(shinRotX, 0.02, 2.05);
        } else if (leg.shin) {
            leg.shin.rotation.x = clampNum(shinRotX, 0.02, 2.05);
        }

        if (leg.anklePivot) {
            leg.anklePivot.rotation.x = clampNum(-0.18 * shinRotX, -0.45, 0.45);
        }
    }

    class EnemyUpperLowerIK {
        constructor() {
            this._states = new Map();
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
                    flinchRoll: 0.0,
                    lastPosX: null,
                    lastPosZ: null
                };
                this._states.set(id, st);
            }
            return st;
        }

        clearSoldierState(soldierId) {
            this._states.delete(soldierId);
        }

        clearAll() {
            this._states.clear();
        }

        triggerEnemyFireKick(soldierId) {
            const st = this._getState(soldierId);
            st.flinchPitch = clampNum(st.flinchPitch - IK_CONFIG.fireKickPitchRad, -0.45, 0.45);
            st.flinchRoll = clampNum(
                st.flinchRoll + (Math.random() < 0.5 ? -1.0 : 1.0) * IK_CONFIG.fireKickRollRad,
                -0.35,
                0.35
            );
        }

        triggerEnemyHitFlinch(soldierId, hitDirSign) {
            const st = this._getState(soldierId);
            const sign = typeof hitDirSign === 'number' && hitDirSign !== 0 ? Math.sign(hitDirSign) : (Math.random() < 0.5 ? -1.0 : 1.0);
            st.flinchPitch = clampNum(st.flinchPitch - IK_CONFIG.hitFlinchPitchRad, -0.55, 0.55);
            st.flinchYaw = clampNum(st.flinchYaw + sign * IK_CONFIG.hitFlinchYawRad, -0.55, 0.55);
            st.flinchRoll = clampNum(st.flinchRoll + sign * IK_CONFIG.hitFlinchRollRad, -0.45, 0.45);
        }

        _classifyLocomotion(soldier, ctx, st, dt) {
            const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
            let vx = vel && typeof vel.x === 'number' ? vel.x : 0.0;
            let vz = vel && typeof vel.z === 'number' ? vel.z : 0.0;

            // 若外部未傳入 velocity，自動用 rootGroup.position 反推幀間速度
            if (Math.hypot(vx, vz) <= 0.02 && soldier.rootGroup && soldier.rootGroup.position) {
                const px = soldier.rootGroup.position.x;
                const pz = soldier.rootGroup.position.z;
                if (st.lastPosX !== null && st.lastPosZ !== null && dt > 1e-4) {
                    vx = (px - st.lastPosX) / dt;
                    vz = (pz - st.lastPosZ) / dt;
                }
                st.lastPosX = px;
                st.lastPosZ = pz;
            } else if (soldier.rootGroup && soldier.rootGroup.position) {
                st.lastPosX = soldier.rootGroup.position.x;
                st.lastPosZ = soldier.rootGroup.position.z;
            }

            const horizSpeed = Math.hypot(vx, vz);

            const explicitSpeed = typeof ctx.moveSpeed === 'number' && !Number.isNaN(ctx.moveSpeed)
                ? Math.max(0.0, ctx.moveSpeed)
                : (typeof soldier.moveSpeed === 'number' && !Number.isNaN(soldier.moveSpeed) ? Math.max(0.0, soldier.moveSpeed) : 0.0);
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

            if (horizSpeed > 0.05) {
                const fwdX = -Math.sin(rootYaw);
                const fwdZ = -Math.cos(rootYaw);
                const rightX = Math.cos(rootYaw);
                const rightZ = -Math.sin(rootYaw);
                forwardSpeed = vx * fwdX + vz * fwdZ;
                rightSpeed = vx * rightX + vz * rightZ;
            } else if (typeof soldier.rightSpeed === 'number' && Math.abs(soldier.rightSpeed) > 0.05) {
                rightSpeed = soldier.rightSpeed;
            } else if (speed > 0.08) {
                forwardSpeed = speed;
            }

            const isMoving = speed > 0.08 || isSliding || Boolean(soldier.isStrafing);
            const absRight = Math.abs(rightSpeed);
            const absForward = Math.abs(forwardSpeed);

            const hasEnoughLateral = absRight >= IK_CONFIG.crabMinLateralSpeed || Boolean(soldier.isStrafing);
            const lateralRatioOk = absForward < 1e-4
                ? hasEnoughLateral
                : absRight >= absForward * IK_CONFIG.crabLateralToForwardRatio;

            const isCrab = isMoving && hasEnoughLateral && lateralRatioOk;
            const isForward = isMoving && !isCrab;
            const isBackward = false;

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
            const decay = Math.exp(-IK_CONFIG.inertiaRecoverRate * dt);
            st.flinchPitch *= decay;
            st.flinchYaw *= decay;
            st.flinchRoll *= decay;
        }

        _stepPelvisAndLegs(THREE, soldier, st, dt, loc) {
            const blendRate = clampNum(dt * 11.0, 0.0, 1.0);
            st.moveBlend = lerpNum(st.moveBlend, loc.isMoving ? 1.0 : 0.0, blendRate);
            st.crouchBlend = lerpNum(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, blendRate);
            st.slideBlend = lerpNum(st.slideBlend, loc.isSliding ? 1.0 : 0.0, blendRate);
            st.forwardBlend = lerpNum(st.forwardBlend, loc.isForward ? 1.0 : 0.0, blendRate);
            st.crabBlend = lerpNum(st.crabBlend, loc.isCrab ? 1.0 : 0.0, blendRate);

            const speedScale = clampNum(loc.speed / 3.0, 0.45, 1.65);
            const freq = lerpNum(IK_CONFIG.baseStepFreq, IK_CONFIG.crabStepFreq, st.crabBlend);
            if (loc.isMoving) {
                st.phase += dt * freq * speedScale;
            }
            st.idleBreathPhase += dt * 2.1;

            const baseThigh = lerpNum(0.0, IK_CONFIG.crouchThighBiasRad, st.crouchBlend);
            const baseKnee = lerpNum(0.08, IK_CONFIG.crouchKneeBiasRad, st.crouchBlend);

            // 前進擺腿
            const sinP = Math.sin(st.phase);
            const cosP = Math.cos(st.phase);

            const fwdLeftThigh = baseThigh + sinP * IK_CONFIG.forwardThighSwingRad;
            const fwdRightThigh = baseThigh - sinP * IK_CONFIG.forwardThighSwingRad;
            const fwdLeftKnee = baseKnee + Math.max(0.0, -cosP) * IK_CONFIG.forwardKneeFlexMaxRad;
            const fwdRightKnee = baseKnee + Math.max(0.0, cosP) * IK_CONFIG.forwardKneeFlexMaxRad;
            const fwdBob = Math.abs(sinP) * IK_CONFIG.forwardPelvisBobAmp;

            // 螃蟹拼步
            const crabLeft = computeCrabShuffleMotion(st.phase, loc.rightSpeed, loc.forwardSpeed, baseThigh, baseKnee, -1.0);
            const crabRight = computeCrabShuffleMotion(st.phase, loc.rightSpeed, loc.forwardSpeed, baseThigh, baseKnee, 1.0);

            const moveW = st.moveBlend;
            const crabW = st.crabBlend * moveW;
            const fwdW = st.forwardBlend * moveW;

            const leftThigh = baseThigh * (1.0 - moveW) + fwdLeftThigh * fwdW + crabLeft.thighRotX * crabW;
            const rightThigh = baseThigh * (1.0 - moveW) + fwdRightThigh * fwdW + crabRight.thighRotX * crabW;
            const leftKnee = baseKnee * (1.0 - moveW) + fwdLeftKnee * fwdW + crabLeft.shinRotX * crabW;
            const rightKnee = baseKnee * (1.0 - moveW) + fwdRightKnee * fwdW + crabRight.shinRotX * crabW;

            const leftSpreadDelta = crabLeft.spreadDeltaRollZ * crabW;
            const rightSpreadDelta = crabRight.spreadDeltaRollZ * crabW;

            const parts = soldier.parts || soldier;
            applySegmentedLeg(parts.leftLeg, leftThigh, leftKnee, leftSpreadDelta, -1.0);
            applySegmentedLeg(parts.rightLeg, rightThigh, rightKnee, rightSpreadDelta, 1.0);

            const pelvis = parts.pelvisGroup || parts.pelvis || null;
            if (pelvis) {
                const basePelvisY = typeof soldier.basePelvisY === 'number'
                    ? soldier.basePelvisY
                    : (typeof pelvis.userData.baseY === 'number' ? pelvis.userData.baseY : pelvis.position.y);
                if (typeof pelvis.userData.baseY !== 'number') {
                    pelvis.userData.baseY = basePelvisY;
                }

                const dropY = st.crouchBlend * IK_CONFIG.crouchPelvisDrop + st.slideBlend * IK_CONFIG.slidePelvisDrop;
                const bobY = fwdBob * fwdW + ((crabLeft.pelvisBobY + crabRight.pelvisBobY) * 0.5) * crabW;
                const breathY = Math.sin(st.idleBreathPhase) * 0.012 * (1.0 - moveW);

                pelvis.position.y = basePelvisY - dropY + bobY + breathY;
                pelvis.position.x = ((crabLeft.pelvisSwayX + crabRight.pelvisSwayX) * 0.5) * crabW;

                const pitchFwd = IK_CONFIG.forwardPelvisPitchRad * fwdW;
                const pitchSlide = IK_CONFIG.slidePelvisPitchRad * st.slideBlend;
                pelvis.rotation.x = pitchFwd + pitchSlide;
                pelvis.rotation.z = ((crabLeft.pelvisRollZ + crabRight.pelvisRollZ) * 0.5) * crabW;
            }
        }

        _stepUpperBody(soldier, st, dt, ctx) {
            const parts = soldier.parts || soldier;
            const torso = parts.upperBodyGroup || parts.torsoGroup || parts.torso || null;
            if (!torso) return;

            let aimYaw = 0.0;
            let aimPitch = 0.0;

            const aimTarget = ctx.aimTarget || ctx.targetPos || null;
            if (aimTarget && soldier.rootGroup && soldier.rootGroup.position) {
                const sPos = soldier.rootGroup.position;
                const dx = aimTarget.x - sPos.x;
                const dz = aimTarget.z - sPos.z;
                const dy = (aimTarget.y || 1.4) - ((sPos.y || 0.0) + (st.crouchBlend > 0.5 ? 1.15 : 1.48));
                const horiz = Math.hypot(dx, dz) || 1.0;

                const worldTargetYaw = Math.atan2(-dx, -dz);
                const rootYaw = soldier.rootGroup.rotation ? soldier.rootGroup.rotation.y : (soldier.yaw || 0.0);
                aimYaw = clampNum(normalizeAngleRad(worldTargetYaw - rootYaw), -IK_CONFIG.aimYawClampRad, IK_CONFIG.aimYawClampRad);
                aimPitch = clampNum(Math.atan2(dy, horiz), -IK_CONFIG.aimPitchClampRad, IK_CONFIG.aimPitchClampRad);
            }

            const breathPitch = Math.sin(st.idleBreathPhase) * 0.018;
            const targetPitch = aimPitch + breathPitch + st.flinchPitch;
            const targetYaw = aimYaw + st.flinchYaw;
            const targetRoll = st.flinchRoll;

            const smooth = clampNum(dt * 14.0, 0.0, 1.0);
            torso.rotation.x = lerpNum(torso.rotation.x, targetPitch, smooth);
            torso.rotation.y = lerpNum(torso.rotation.y, targetYaw, smooth);
            torso.rotation.z = lerpNum(torso.rotation.z, targetRoll, smooth);
        }

        updateSoldier(soldier, deltaTime, ikContext) {
            const THREE = global.THREE;
            if (!THREE || !soldier || !soldier.alive || !soldier.rootGroup) return;

            const dt = clampNum(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const ctx = ikContext || {};
            const st = this._getState(soldier.id);

            const loc = this._classifyLocomotion(soldier, ctx, st, dt);
            this._stepInertia(st, dt);
            this._stepPelvisAndLegs(THREE, soldier, st, dt, loc);
            this._stepUpperBody(soldier, st, dt, ctx);
        }
    }

    const upperLowerIKInstance = new EnemyUpperLowerIK();

    const moduleExport = {
        EnemyUpperLowerIKClass: EnemyUpperLowerIK,
        instance: upperLowerIKInstance,
        IK_CONFIG: IK_CONFIG
    };

    TacticalWarfare.EnemyUpperLowerIK = upperLowerIKInstance;
    TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);

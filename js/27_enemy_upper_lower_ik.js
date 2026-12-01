/**
 * ============================================================================
 * 27_enemy_upper_lower_ik.js
 * 敵軍骨骼上下半身分離、雙手握槍 Two-Bone Arm IK 對齊與非打斷式受擊抽動
 * ============================================================================
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('27_enemy_upper_lower_ik.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;

    const UPPER_LOWER_IK_CONFIG = Object.freeze({
        maxTorsoTwistYaw: 0.85,
        maxHeadTurnYaw: 0.56,
        minAimPitch: -0.75,
        maxAimPitch: 0.75,
        torsoPitchRatio: 0.22,
        headPitchRatio: 0.68,
        smoothSpeed: 14.0,
        lowerTurnSpeed: 12.0,
        fireKickStrength: 0.24,
        fireKickDecay: 20.0,
        flinchDecay: 16.0,
        flinchMaxPitch: 0.34,
        flinchMaxYaw: 0.26,
        flinchMaxRoll: 0.22,
        flinchMaxOffset: 0.045,
        defaultUpperLen: 0.25,
        defaultForeLen: 0.23
    });

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function normalizeAngle(angle) {
        let a = angle;
        while (a > Math.PI) {
            a -= Math.PI * 2;
        }
        while (a < -Math.PI) {
            a += Math.PI * 2;
        }
        return a;
    }

    function lerpAngle(current, target, alpha) {
        const diff = normalizeAngle(target - current);
        return normalizeAngle(current + diff * alpha);
    }

    function solveTwoBoneElbow(THREE, rootPos, targetPos, len1, len2, poleHintVec) {
        const toTarget = new THREE.Vector3().subVectors(targetPos, rootPos);
        const rawDist = toTarget.length();
        const maxReach = Math.max(0.04, (len1 + len2) * 0.992);
        const minReach = Math.max(0.02, Math.abs(len1 - len2) + 0.025);
        const clampedDist = clamp(rawDist, minReach, maxReach);

        const dir = rawDist > 1e-6
            ? toTarget.clone().multiplyScalar(1 / rawDist)
            : new THREE.Vector3(0, 0, -1);

        const cosShoulder = clamp(
            (len1 * len1 + clampedDist * clampedDist - len2 * len2) / (2 * len1 * clampedDist),
            -1,
            1
        );
        const shoulderAngle = Math.acos(cosShoulder);

        const pole = poleHintVec
            ? poleHintVec.clone().normalize()
            : new THREE.Vector3(0, -1, 0);

        let bendAxis = new THREE.Vector3().crossVectors(dir, pole);
        if (bendAxis.lengthSq() < 1e-6) {
            bendAxis = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(1, 0, 0));
        }
        bendAxis.normalize();

        const elbowDir = dir.clone().applyAxisAngle(bendAxis, -shoulderAngle).normalize();
        const elbowPos = rootPos.clone().addScaledVector(elbowDir, len1);
        const clampedTarget = rootPos.clone().addScaledVector(dir, clampedDist);

        return {
            elbowPos: elbowPos,
            targetPos: clampedTarget,
            upperDir: elbowDir,
            foreDir: clampedTarget.clone().sub(elbowPos).normalize()
        };
    }

    class EnemyUpperLowerIK {
        constructor() {
            this.initialized = false;
            this.soldierManager = null;
            this._rigStates = new Map();
            this._unsubscribers = [];
        }

        init(options) {
            const opts = options || {};
            this.soldierManager = opts.soldierManager || TacticalWarfare.EnemySoldierMesh || null;

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        _bindEvents() {
            if (!EventBus || !Events) {
                return;
            }

            if (Events.ENEMY_HIT) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!id) return;
                        const dmg = payload && typeof payload.damage === 'number' ? payload.damage : 25;
                        const isHead = Boolean(payload && payload.isHeadshot);
                        const intensity = clamp((dmg / 45) * (isHead ? 1.35 : 1.0), 0.35, 1.5);
                        const dirSign = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
                            ? clamp(payload.hitDir.x, -1, 1)
                            : (Math.random() > 0.5 ? 1 : -1);
                        this.triggerHitFlinch(id, intensity, dirSign);
                    })
                );
            }

            if (Events.ENEMY_KILL) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_KILL, (payload) => {
                        const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (id) {
                            this._rigStates.delete(id);
                        }
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this._rigStates.clear();
                    })
                );
            }
        }

        _getOrCreateState(id) {
            let st = this._rigStates.get(id);
            if (!st) {
                st = {
                    lowerYaw: 0,
                    torsoYaw: 0,
                    torsoPitch: 0,
                    headYaw: 0,
                    headPitch: 0,
                    aimPitch: 0,
                    fireKick: 0,
                    walkPhase: Math.random() * Math.PI * 2,
                    slideBlend: 0,
                    flinchPitch: 0,
                    flinchYaw: 0,
                    flinchRoll: 0,
                    flinchX: 0,
                    flinchY: 0,
                    flinchZ: 0
                };
                this._rigStates.set(id, st);
            }
            return st;
        }

        triggerEnemyFireKick(soldierId) {
            if (!soldierId) return;
            const st = this._getOrCreateState(soldierId);
            st.fireKick = clamp(st.fireKick + UPPER_LOWER_IK_CONFIG.fireKickStrength, 0, 0.48);
        }

        triggerHitFlinch(soldierId, intensity, dirSign) {
            if (!soldierId) return;
            const st = this._getOrCreateState(soldierId);
            const mag = clamp(typeof intensity === 'number' ? intensity : 1.0, 0.2, 1.6);
            const side = typeof dirSign === 'number' ? clamp(dirSign, -1, 1) : 0;

            st.flinchPitch = clamp(
                st.flinchPitch + UPPER_LOWER_IK_CONFIG.flinchMaxPitch * mag,
                -UPPER_LOWER_IK_CONFIG.flinchMaxPitch,
                UPPER_LOWER_IK_CONFIG.flinchMaxPitch
            );
            st.flinchYaw = clamp(
                st.flinchYaw + side * UPPER_LOWER_IK_CONFIG.flinchMaxYaw * mag,
                -UPPER_LOWER_IK_CONFIG.flinchMaxYaw,
                UPPER_LOWER_IK_CONFIG.flinchMaxYaw
            );
            st.flinchRoll = clamp(
                st.flinchRoll - side * UPPER_LOWER_IK_CONFIG.flinchMaxRoll * mag,
                -UPPER_LOWER_IK_CONFIG.flinchMaxRoll,
                UPPER_LOWER_IK_CONFIG.flinchMaxRoll
            );
            st.flinchX = clamp(
                st.flinchX + side * UPPER_LOWER_IK_CONFIG.flinchMaxOffset * 0.65 * mag,
                -UPPER_LOWER_IK_CONFIG.flinchMaxOffset,
                UPPER_LOWER_IK_CONFIG.flinchMaxOffset
            );
            st.flinchY = clamp(
                st.flinchY - UPPER_LOWER_IK_CONFIG.flinchMaxOffset * 0.55 * mag,
                -UPPER_LOWER_IK_CONFIG.flinchMaxOffset,
                UPPER_LOWER_IK_CONFIG.flinchMaxOffset
            );
            st.flinchZ = clamp(
                st.flinchZ + UPPER_LOWER_IK_CONFIG.flinchMaxOffset * 0.85 * mag,
                -UPPER_LOWER_IK_CONFIG.flinchMaxOffset,
                UPPER_LOWER_IK_CONFIG.flinchMaxOffset
            );
        }

        _updateAdditiveDynamics(st, dt) {
            st.fireKick *= Math.exp(-UPPER_LOWER_IK_CONFIG.fireKickDecay * dt);
            const flinchDecay = Math.exp(-UPPER_LOWER_IK_CONFIG.flinchDecay * dt);
            st.flinchPitch *= flinchDecay;
            st.flinchYaw *= flinchDecay;
            st.flinchRoll *= flinchDecay;
            st.flinchX *= flinchDecay;
            st.flinchY *= flinchDecay;
            st.flinchZ *= flinchDecay;
        }

        _updateLowerBody(soldier, st, dt, ctx) {
            const moveSpeed = typeof ctx.moveSpeed === 'number' ? ctx.moveSpeed : 0;
            const isCrouching = Boolean(ctx.isCrouching || soldier.isCrouching);
            const isSliding = Boolean(ctx.isSliding);
            const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;

            const slideTarget = isSliding ? 1.0 : 0.0;
            st.slideBlend = lerp(st.slideBlend, slideTarget, 1 - Math.exp(-15 * dt));

            let desiredLowerYaw = typeof soldier.yaw === 'number' ? soldier.yaw : 0;
            if (vel && typeof vel.x === 'number' && typeof vel.z === 'number') {
                const horizMag = Math.hypot(vel.x, vel.z);
                if (horizMag > 0.25) {
                    desiredLowerYaw = Math.atan2(-vel.x, -vel.z);
                }
            } else if (typeof ctx.moveYaw === 'number') {
                desiredLowerYaw = ctx.moveYaw;
            }

            const lowerAlpha = 1 - Math.exp(-UPPER_LOWER_IK_CONFIG.lowerTurnSpeed * dt);
            st.lowerYaw = lerpAngle(st.lowerYaw, desiredLowerYaw, lowerAlpha);

            if (soldier.rootGroup) {
                soldier.rootGroup.rotation.y = st.lowerYaw;
            }

            const crouchDrop = isCrouching ? -0.32 : 0;
            const slideDrop = -0.22 * st.slideBlend;
            const baseBodyY = crouchDrop + slideDrop;

            if (soldier.bodyPivot) {
                soldier.bodyPivot.position.y = lerp(
                    soldier.bodyPivot.position.y,
                    baseBodyY + st.flinchY,
                    1 - Math.exp(-12 * dt)
                );
                soldier.bodyPivot.position.x = lerp(
                    soldier.bodyPivot.position.x,
                    st.flinchX,
                    1 - Math.exp(-14 * dt)
                );
                soldier.bodyPivot.position.z = lerp(
                    soldier.bodyPivot.position.z,
                    st.flinchZ,
                    1 - Math.exp(-14 * dt)
                );
                soldier.bodyPivot.rotation.x = lerp(
                    soldier.bodyPivot.rotation.x,
                    0.34 * st.slideBlend + st.flinchPitch * 0.45,
                    1 - Math.exp(-12 * dt)
                );
                soldier.bodyPivot.rotation.z = lerp(
                    soldier.bodyPivot.rotation.z,
                    st.flinchRoll * 0.5,
                    1 - Math.exp(-12 * dt)
                );
            }

            if (st.slideBlend > 0.25) {
                const slideLegPitch = -0.85 * st.slideBlend;
                if (soldier.leftLegPivot) {
                    soldier.leftLegPivot.rotation.x = lerp(soldier.leftLegPivot.rotation.x, -0.35 * st.slideBlend, 1 - Math.exp(-14 * dt));
                }
                if (soldier.rightLegPivot) {
                    soldier.rightLegPivot.rotation.x = lerp(soldier.rightLegPivot.rotation.x, slideLegPitch, 1 - Math.exp(-14 * dt));
                }
            } else if (moveSpeed > 0.25) {
                st.walkPhase += (5.5 + moveSpeed * 1.45) * dt;
                const legSwing = Math.sin(st.walkPhase) * clamp(moveSpeed * 0.12, 0.08, 0.58);
                if (soldier.leftLegPivot) soldier.leftLegPivot.rotation.x = legSwing;
                if (soldier.rightLegPivot) soldier.rightLegPivot.rotation.x = -legSwing;
            } else {
                const decay = Math.exp(-10 * dt);
                if (soldier.leftLegPivot) soldier.leftLegPivot.rotation.x *= decay;
                if (soldier.rightLegPivot) soldier.rightLegPivot.rotation.x *= decay;
            }
        }

        _computeAimAngles(soldier, st, ctx) {
            const hasTarget = Boolean(ctx.hasTarget && ctx.aimTarget);
            let desiredTorsoYaw = 0;
            let desiredHeadYaw = 0;
            let desiredAimPitch = 0;

            if (hasTarget) {
                const isCrouching = Boolean(ctx.isCrouching || soldier.isCrouching);
                const shoulderX = soldier.position.x;
                const shoulderY = soldier.position.y + (isCrouching ? 1.03 : 1.38) - 0.22 * st.slideBlend;
                const shoulderZ = soldier.position.z;

                const dx = ctx.aimTarget.x - shoulderX;
                const dy = ctx.aimTarget.y - shoulderY;
                const dz = ctx.aimTarget.z - shoulderZ;
                const horizDist = Math.max(0.05, Math.sqrt(dx * dx + dz * dz));

                const worldYawToTarget = Math.atan2(-dx, -dz);
                const relYaw = normalizeAngle(worldYawToTarget - st.lowerYaw);

                desiredTorsoYaw = clamp(
                    relYaw * 0.68,
                    -UPPER_LOWER_IK_CONFIG.maxTorsoTwistYaw,
                    UPPER_LOWER_IK_CONFIG.maxTorsoTwistYaw
                );
                desiredHeadYaw = clamp(
                    relYaw - desiredTorsoYaw,
                    -UPPER_LOWER_IK_CONFIG.maxHeadTurnYaw,
                    UPPER_LOWER_IK_CONFIG.maxHeadTurnYaw
                );

                const rawPitch = Math.atan2(dy, horizDist);
                desiredAimPitch = clamp(
                    rawPitch,
                    UPPER_LOWER_IK_CONFIG.minAimPitch,
                    UPPER_LOWER_IK_CONFIG.maxAimPitch
                );
            }

            const alpha = 1 - Math.exp(-UPPER_LOWER_IK_CONFIG.smoothSpeed * dt);
            st.torsoYaw = lerpAngle(st.torsoYaw, desiredTorsoYaw, alpha);
            st.headYaw = lerpAngle(st.headYaw, desiredHeadYaw, alpha);
            st.aimPitch = lerp(st.aimPitch, desiredAimPitch, alpha);
            st.torsoPitch = lerp(st.torsoPitch, desiredAimPitch * UPPER_LOWER_IK_CONFIG.torsoPitchRatio, alpha);
            st.headPitch = lerp(st.headPitch, desiredAimPitch * UPPER_LOWER_IK_CONFIG.headPitchRatio, alpha);
        }

        _applyUpperBodyAndTwoBoneIK(THREE, soldier, st, dt) {
            const effectiveTorsoYaw = clamp(
                st.torsoYaw + st.flinchYaw * 0.65,
                -Math.PI * 0.65,
                Math.PI * 0.65
            );
            const effectiveTorsoPitch = clamp(
                st.torsoPitch - st.flinchPitch * 0.55 - st.fireKick * 0.25,
                -0.85,
                0.85
            );

            if (soldier.torsoMesh) {
                soldier.torsoMesh.rotation.y = effectiveTorsoYaw;
                soldier.torsoMesh.rotation.x = effectiveTorsoPitch;
                soldier.torsoMesh.rotation.z = st.flinchRoll * 0.45;
            }

            if (soldier.headGroup) {
                soldier.headGroup.rotation.y = clamp(
                    effectiveTorsoYaw + st.headYaw + st.flinchYaw * 0.35,
                    -Math.PI * 0.75,
                    Math.PI * 0.75
                );
                soldier.headGroup.rotation.x = clamp(
                    st.headPitch - st.flinchPitch * 0.65,
                    -0.95,
                    0.95
                );
                soldier.headGroup.rotation.z = st.flinchRoll * 0.65;
            }

            if (!soldier.bodyPivot || !soldier.rightArmPivot || !soldier.leftArmPivot) {
                return;
            }

            const pitchLift = -st.aimPitch;
            const recoilLift = st.fireKick * 0.85 + st.flinchPitch * 0.45;

            if (soldier.weaponHoldGroup) {
                soldier.weaponHoldGroup.position.y = lerp(
                    soldier.weaponHoldGroup.position.y,
                    1.345 + Math.sin(pitchLift) * 0.14 + recoilLift * 0.08,
                    1 - Math.exp(-18 * dt)
                );
                soldier.weaponHoldGroup.rotation.x = lerp(
                    soldier.weaponHoldGroup.rotation.x,
                    pitchLift - recoilLift * 0.75,
                    1 - Math.exp(-18 * dt)
                );
                soldier.weaponHoldGroup.rotation.y = lerp(
                    soldier.weaponHoldGroup.rotation.y,
                    -0.05 + effectiveTorsoYaw * 0.55,
                    1 - Math.exp(-18 * dt)
                );
                soldier.weaponHoldGroup.rotation.z = lerp(
                    soldier.weaponHoldGroup.rotation.z,
                    0.02 + st.flinchRoll * 0.5,
                    1 - Math.exp(-18 * dt)
                );
                soldier.weaponHoldGroup.updateMatrixWorld(true);
            }

            const rGripLocal = new THREE.Vector3(0.0, -0.072, -0.006);
            const lHandguardLocal = new THREE.Vector3(0.0, -0.018, -0.335);

            if (soldier.weaponHoldGroup) {
                soldier.weaponHoldGroup.localToWorld(rGripLocal);
                soldier.bodyPivot.worldToLocal(rGripLocal);
                soldier.weaponHoldGroup.localToWorld(lHandguardLocal);
                soldier.bodyPivot.worldToLocal(lHandguardLocal);
            } else {
                rGripLocal.set(0.225, 1.273, -0.231);
                lHandguardLocal.set(0.195, 1.327, -0.560);
            }

            const downVec = new THREE.Vector3(0, -1, 0);

            // 右臂 Two-Bone IK
            const rShoulder = soldier.rightArmPivot.position.clone();
            const rPole = new THREE.Vector3(0.45, -0.75, 0.25);
            const rSolved = solveTwoBoneElbow(
                THREE,
                rShoulder,
                rGripLocal,
                UPPER_LOWER_IK_CONFIG.defaultUpperLen,
                UPPER_LOWER_IK_CONFIG.defaultForeLen,
                rPole
            );

            soldier.rightArmPivot.rotation.set(0, 0, 0);
            const rUpperGroup = soldier.rightArmPivot.children.find((c) => c && c.children && c.children.length > 0 && c !== soldier.rightArmPivot.children[0]);
            if (rUpperGroup) {
                rUpperGroup.quaternion.setFromUnitVectors(downVec, rSolved.upperDir);
            }

            // 左臂 Two-Bone IK
            const lShoulder = soldier.leftArmPivot.position.clone();
            const lPole = new THREE.Vector3(-0.25, -0.85, -0.20);
            const lSolved = solveTwoBoneElbow(
                THREE,
                lShoulder,
                lHandguardLocal,
                UPPER_LOWER_IK_CONFIG.defaultUpperLen,
                UPPER_LOWER_IK_CONFIG.defaultForeLen,
                lPole
            );

            soldier.leftArmPivot.rotation.set(0, 0, 0);
            const lUpperGroup = soldier.leftArmPivot.children.find((c) => c && c.children && c.children.length > 0 && c !== soldier.leftArmPivot.children[0]);
            if (lUpperGroup) {
                lUpperGroup.quaternion.setFromUnitVectors(downVec, lSolved.upperDir);
            }
        }

        updateSoldier(soldier, deltaTime, ikCtx) {
            const THREE = global.THREE;
            if (!THREE || !soldier || !soldier.alive || !soldier.rootGroup) {
                return;
            }

            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const ctx = ikCtx || {};
            const st = this._getOrCreateState(soldier.id);

            this._updateAdditiveDynamics(st, dt);
            this._updateLowerBody(soldier, st, dt, ctx);
            this._computeAimAngles(soldier, st, ctx);
            this._applyUpperBodyAndTwoBoneIK(THREE, soldier, st, dt);
        }

        updateBatch(deltaTime, contextsByIdOrList) {
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') {
                return;
            }

            const soldiers = this.soldierManager.getAllSoldiers();
            const isMap = contextsByIdOrList && typeof contextsByIdOrList.get === 'function';

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || !s.alive) continue;
                const ctx = isMap ? contextsByIdOrList.get(s.id) : null;
                this.updateSoldier(s, deltaTime, ctx);
            }
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i = i + 1) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this._rigStates.clear();
            this.initialized = false;
        }
    }

    const enemyUpperLowerIKInstance = new EnemyUpperLowerIK();

    const moduleExport = {
        EnemyUpperLowerIKClass: EnemyUpperLowerIK,
        instance: enemyUpperLowerIKInstance,
        UPPER_LOWER_IK_CONFIG: UPPER_LOWER_IK_CONFIG
    };

    TacticalWarfare.EnemyUpperLowerIK = enemyUpperLowerIKInstance;
    TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);

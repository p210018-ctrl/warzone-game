/**
 * ============================================================================
 * 27_enemy_upper_lower_ik.js
 * 敵軍骨骼關節解耦、手掌前臂連接對齊、戰術步態/蹲行/螃蟹步與非打斷受擊回饋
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

    const GAIT_IK_CONFIG = Object.freeze({
        // 上半身與瞄準限制
        maxTorsoYaw: 0.85,
        maxHeadYaw: 0.56,
        minAimPitch: -0.75,
        maxAimPitch: 0.75,
        torsoPitchRatio: 0.22,
        headPitchRatio: 0.68,
        aimSmoothSpeed: 14.5,
        lowerTurnSpeed: 12.5,

        // 肢體長度與關節慣性
        upperArmLen: 0.25,
        foreArmLen: 0.23,
        shoulderBobScale: 0.018,
        forearmLagSpeed: 8.5,
        forearmRecoilLag: 0.14,

        // 下半身與步態
        pelvisSwayYaw: 0.065,
        pelvisSwayRoll: 0.045,
        pelvisBobAmp: 0.024,
        crouchPelvisDrop: -0.34,
        slidePelvisDrop: -0.22,
        crabStrideAmp: 0.36,
        backstepStrideScale: 0.72,
        backstepCadenceBoost: 1.24,

        // 開火後座與受擊抽動
        fireKickStrength: 0.24,
        fireKickDecay: 20.0,
        flinchDecay: 16.0,
        flinchMaxPitch: 0.34,
        flinchMaxYaw: 0.26,
        flinchMaxRoll: 0.22,
        flinchMaxOffset: 0.045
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
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
    }

    function lerpAngle(current, target, alpha) {
        const diff = normalizeAngle(target - current);
        return normalizeAngle(current + diff * alpha);
    }

    /**
     * 雙關節（上臂 + 前臂）Two-Bone IK 求解器
     */
    function solveTwoBoneArmIK(THREE, rootPos, targetPos, len1, len2, poleHintVec) {
        const toTarget = new THREE.Vector3().subVectors(targetPos, rootPos);
        const rawDist = toTarget.length();
        const minReach = Math.max(0.02, Math.abs(len1 - len2) + 0.02);
        const maxReach = Math.max(minReach + 0.02, (len1 + len2) * 0.994);
        const dist = clamp(rawDist, minReach, maxReach);

        const dir = rawDist > 1e-6
            ? toTarget.clone().multiplyScalar(1 / rawDist)
            : new THREE.Vector3(0, 0, -1);

        const cosShoulder = clamp(
            (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist),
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

        const upperDir = dir.clone().applyAxisAngle(bendAxis, -shoulderAngle).normalize();
        const elbowPos = rootPos.clone().addScaledVector(upperDir, len1);
        const clampedTarget = rootPos.clone().addScaledVector(dir, dist);
        const foreDir = clampedTarget.clone().sub(elbowPos).normalize();

        return {
            upperDir: upperDir,
            foreDir: foreDir,
            elbowPos: elbowPos,
            targetPos: clampedTarget
        };
    }

    /**
     * 解析手臂節點（上臂、前臂、手掌/手腕）並確保手掌與前臂末端連接
     */
    function resolveArmHierarchy(pivot) {
        if (!pivot) {
            return { upper: null, fore: null, hand: null };
        }

        let upper = pivot.upperArm || pivot.upperGroup || null;
        let fore = pivot.foreArm || pivot.lowerArm || pivot.forearmGroup || null;
        let hand = pivot.handGroup || pivot.handMesh || pivot.wristGroup || null;

        if ((!upper || !fore || !hand) && Array.isArray(pivot.children)) {
            const limbNodes = [];
            for (let i = 0; i < pivot.children.length; i = i + 1) {
                const ch = pivot.children[i];
                if (!ch || (ch.userData && ch.userData.isIkIgnore)) continue;
                limbNodes.push(ch);
            }

            if (!upper && limbNodes[0]) upper = limbNodes[0];

            if (upper && Array.isArray(upper.children)) {
                for (let j = 0; j < upper.children.length; j = j + 1) {
                    const uChild = upper.children[j];
                    if (!uChild || (uChild.userData && uChild.userData.isIkIgnore)) continue;
                    const n = String(uChild.name || '').toLowerCase();
                    if (!fore && (n.indexOf('fore') !== -1 || n.indexOf('lower') !== -1 || n.indexOf('elbow') !== -1)) {
                        fore = uChild;
                    } else if (!hand && (n.indexOf('hand') !== -1 || n.indexOf('palm') !== -1 || n.indexOf('wrist') !== -1)) {
                        hand = uChild;
                    }
                }
                if (!fore && limbNodes[1]) {
                    fore = limbNodes[1];
                }
            }

            if (!hand && fore && Array.isArray(fore.children)) {
                for (let k = 0; k < fore.children.length; k = k + 1) {
                    const fChild = fore.children[k];
                    if (!fChild || (fChild.userData && fChild.userData.isIkIgnore)) continue;
                    const fn = String(fChild.name || '').toLowerCase();
                    if (fn.indexOf('hand') !== -1 || fn.indexOf('palm') !== -1 || fn.indexOf('wrist') !== -1 || k === fore.children.length - 1) {
                        hand = fChild;
                        break;
                    }
                }
            }

            if (!hand) {
                for (let m = 0; m < limbNodes.length; m = m + 1) {
                    const candidate = limbNodes[m];
                    if (candidate !== upper && candidate !== fore) {
                        const cn = String(candidate.name || '').toLowerCase();
                        if (cn.indexOf('hand') !== -1 || cn.indexOf('palm') !== -1 || cn.indexOf('wrist') !== -1) {
                            hand = candidate;
                            break;
                        }
                    }
                }
            }
        }

        return { upper: upper, fore: fore, hand: hand };
    }

    /**
     * 確保手掌/手腕位於前臂末端並對齊握把/護木目標點，消除手掌與手臂分開
     */
    function connectHandToForearmAndTarget(THREE, pivot, parts, solved, handTargetLocal, foreLen) {
        if (!pivot || !parts || !parts.upper) return;

        const downVec = new THREE.Vector3(0, -1, 0);
        parts.upper.quaternion.setFromUnitVectors(downVec, solved.upperDir);
        parts.upper.updateMatrixWorld(true);

        const elbowPosInPivot = pivot.worldToLocal(
            parts.upper.localToWorld(new THREE.Vector3(0, -foreLen * (GAIT_IK_CONFIG.upperArmLen / GAIT_IK_CONFIG.foreArmLen), 0))
        );

        if (parts.fore) {
            if (parts.fore.parent !== pivot) {
                parts.fore.position.copy(elbowPosInPivot);
            }
            const foreInPivotDir = new THREE.Vector3().subVectors(solved.targetPos, elbowPosInPivot);
            if (foreInPivotDir.lengthSq() < 1e-6) {
                foreInPivotDir.copy(solved.foreDir);
            } else {
                foreInPivotDir.normalize();
            }

            if (parts.fore.parent === pivot) {
                parts.fore.quaternion.setFromUnitVectors(downVec, foreInPivotDir);
            } else {
                const foreWorldDir = pivot.localToWorld(foreInPivotDir.clone()).sub(pivot.localToWorld(elbowPosInPivot.clone())).normalize();
                const foreLocalDir = parts.fore.parent
                    ? parts.fore.parent.worldToLocal(parts.fore.parent.localToWorld(new THREE.Vector3(0, 0, 0)).add(foreWorldDir)).normalize()
                    : foreWorldDir;
                parts.fore.quaternion.setFromUnitVectors(downVec, foreLocalDir);
            }
            parts.fore.updateMatrixWorld(true);
        }

        if (parts.hand) {
            const wristAnchorInPivot = parts.fore
                ? pivot.worldToLocal(parts.fore.localToWorld(new THREE.Vector3(0, -foreLen, 0)))
                : solved.targetPos.clone();

            const finalWristPos = handTargetLocal
                ? wristAnchorInPivot.clone().lerp(handTargetLocal, 0.85)
                : wristAnchorInPivot;

            if (parts.hand.parent === parts.fore) {
                const handLocalPos = parts.fore.worldToLocal(pivot.localToWorld(finalWristPos.clone()));
                parts.hand.position.copy(handLocalPos);
                if (handTargetLocal) {
                    const targetInHandParent = parts.fore.worldToLocal(pivot.localToWorld(handTargetLocal.clone()));
                    const aimVec = targetInHandParent.sub(handLocalPos);
                    if (aimVec.lengthSq() > 1e-6) {
                        aimVec.normalize();
                        parts.hand.quaternion.setFromUnitVectors(downVec, aimVec);
                    }
                }
            } else if (parts.hand.parent === parts.upper) {
                const handLocalPos = parts.upper.worldToLocal(pivot.localToWorld(finalWristPos.clone()));
                parts.hand.position.copy(handLocalPos);
            } else {
                parts.hand.position.copy(finalWristPos);
                if (handTargetLocal) {
                    const aimVec = handTargetLocal.clone().sub(finalWristPos);
                    if (aimVec.lengthSq() > 1e-6) {
                        aimVec.normalize();
                        parts.hand.quaternion.setFromUnitVectors(downVec, aimVec);
                    }
                }
            }
        }
    }

    class EnemyUpperLowerIK {
        constructor() {
            this.initialized = false;
            this.soldierManager = null;
            this._states = new Map();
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
            if (!EventBus || !Events) return;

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
                        if (id) this._states.delete(id);
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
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
                    gaitPhase: Math.random() * Math.PI * 2,
                    strideBlend: 0,
                    crouchBlend: 0,
                    slideBlend: 0,
                    torsoYaw: 0,
                    torsoPitch: 0,
                    headYaw: 0,
                    headPitch: 0,
                    aimPitch: 0,
                    prevVelX: 0,
                    prevVelZ: 0,
                    inertialLeanX: 0,
                    inertialLeanZ: 0,
                    forearmLagPitch: 0,
                    forearmLagYaw: 0,
                    fireKick: 0,
                    flinchPitch: 0,
                    flinchYaw: 0,
                    flinchRoll: 0,
                    flinchX: 0,
                    flinchY: 0,
                    flinchZ: 0
                };
                this._states.set(id, st);
            }
            return st;
        }

        triggerEnemyFireKick(soldierId) {
            if (!soldierId) return;
            const st = this._getState(soldierId);
            st.fireKick = clamp(st.fireKick + GAIT_IK_CONFIG.fireKickStrength, 0, 0.48);
            st.forearmLagPitch = clamp(st.forearmLagPitch + GAIT_IK_CONFIG.forearmRecoilLag, -0.35, 0.35);
        }

        triggerHitFlinch(soldierId, intensity, dirSign) {
            if (!soldierId) return;
            const st = this._getState(soldierId);
            const mag = clamp(typeof intensity === 'number' ? intensity : 1.0, 0.2, 1.6);
            const side = typeof dirSign === 'number' ? clamp(dirSign, -1, 1) : 0;

            st.flinchPitch = clamp(st.flinchPitch + GAIT_IK_CONFIG.flinchMaxPitch * mag, -GAIT_IK_CONFIG.flinchMaxPitch, GAIT_IK_CONFIG.flinchMaxPitch);
            st.flinchYaw = clamp(st.flinchYaw + side * GAIT_IK_CONFIG.flinchMaxYaw * mag, -GAIT_IK_CONFIG.flinchMaxYaw, GAIT_IK_CONFIG.flinchMaxYaw);
            st.flinchRoll = clamp(st.flinchRoll - side * GAIT_IK_CONFIG.flinchMaxRoll * mag, -GAIT_IK_CONFIG.flinchMaxRoll, GAIT_IK_CONFIG.flinchMaxRoll);
            st.flinchX = clamp(st.flinchX + side * GAIT_IK_CONFIG.flinchMaxOffset * 0.65 * mag, -GAIT_IK_CONFIG.flinchMaxOffset, GAIT_IK_CONFIG.flinchMaxOffset);
            st.flinchY = clamp(st.flinchY - GAIT_IK_CONFIG.flinchMaxOffset * 0.55 * mag, -GAIT_IK_CONFIG.flinchMaxOffset, GAIT_IK_CONFIG.flinchMaxOffset);
            st.flinchZ = clamp(st.flinchZ + GAIT_IK_CONFIG.flinchMaxOffset * 0.85 * mag, -GAIT_IK_CONFIG.flinchMaxOffset, GAIT_IK_CONFIG.flinchMaxOffset);
        }

        _updateDynamicsAndInertia(soldier, st, dt, ctx) {
            st.fireKick *= Math.exp(-GAIT_IK_CONFIG.fireKickDecay * dt);
            const flinchDecay = Math.exp(-GAIT_IK_CONFIG.flinchDecay * dt);
            st.flinchPitch *= flinchDecay;
            st.flinchYaw *= flinchDecay;
            st.flinchRoll *= flinchDecay;
            st.flinchX *= flinchDecay;
            st.flinchY *= flinchDecay;
            st.flinchZ *= flinchDecay;

            const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
            const vx = vel && typeof vel.x === 'number' ? vel.x : 0;
            const vz = vel && typeof vel.z === 'number' ? vel.z : 0;

            const accelX = (vx - st.prevVelX) / Math.max(dt, 0.008);
            const accelZ = (vz - st.prevVelZ) / Math.max(dt, 0.008);
            st.prevVelX = vx;
            st.prevVelZ = vz;

            const targetLeanZ = clamp(-accelZ * 0.012 - vz * 0.018, -0.14, 0.14);
            const targetLeanX = clamp(accelX * 0.012 + vx * 0.014, -0.14, 0.14);
            st.inertialLeanZ = lerp(st.inertialLeanZ, targetLeanZ, 1 - Math.exp(-10 * dt));
            st.inertialLeanX = lerp(st.inertialLeanX, targetLeanX, 1 - Math.exp(-10 * dt));

            // 前臂比上臂慢半拍產生細微慣性回彈
            const lagAlpha = 1 - Math.exp(-GAIT_IK_CONFIG.forearmLagSpeed * dt);
            const targetLagPitch = clamp(-accelZ * 0.015 + st.fireKick * 0.35, -0.22, 0.25);
            const targetLagYaw = clamp(-accelX * 0.014, -0.22, 0.22);
            st.forearmLagPitch = lerp(st.forearmLagPitch, targetLagPitch, lagAlpha);
            st.forearmLagYaw = lerp(st.forearmLagYaw, targetLagYaw, lagAlpha);
        }

        _classifyMovementMode(soldier, st, ctx) {
            const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
            const vx = vel && typeof vel.x === 'number' ? vel.x : 0;
            const vz = vel && typeof vel.z === 'number' ? vel.z : 0;
            const horizSpeed = Math.hypot(vx, vz);
            const moveSpeed = typeof ctx.moveSpeed === 'number' && ctx.moveSpeed > 0 ? ctx.moveSpeed : horizSpeed;

            const isCrouching = Boolean(ctx.isCrouching || soldier.isCrouching);
            const isSliding = Boolean(ctx.isSliding);

            const aimYaw = soldier.rootGroup && soldier.rootGroup.rotation
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0);

            // 將世界水平速度投影到角色面朝方向（-sin(yaw), -cos(yaw)）與側向（cos(yaw), -sin(yaw)）
            let fwdSpeed = 0;
            let rightSpeed = 0;
            if (horizSpeed > 0.18) {
                const fwdX = -Math.sin(aimYaw);
                const fwdZ = -Math.cos(aimYaw);
                const rightX = Math.cos(aimYaw);
                const rightZ = -Math.sin(aimYaw);
                fwdSpeed = vx * fwdX + vz * fwdZ;
                rightSpeed = vx * rightX + vz * rightZ;
            } else if (moveSpeed > 0.18) {
                fwdSpeed = moveSpeed;
            }

            const absFwd = Math.abs(fwdSpeed);
            const absRight = Math.abs(rightSpeed);
            const isStrafing = absRight > Math.max(0.28, absFwd * 0.72);
            const isRetreating = !isStrafing && fwdSpeed < -0.22;
            const isAdvancing = !isStrafing && !isRetreating && (fwdSpeed > 0.22 || moveSpeed > 0.22);

            return {
                speed: Math.max(moveSpeed, horizSpeed),
                fwdSpeed: fwdSpeed,
                rightSpeed: rightSpeed,
                isCrouching: isCrouching,
                isSliding: isSliding,
                isStrafing: isStrafing,
                isRetreating: isRetreating,
                isAdvancing: isAdvancing
            };
        }

        _updateLowerBodyGait(soldier, st, dt, mode) {
            const activeMove = mode.speed > 0.18 || mode.isSliding;
            const strideTarget = activeMove ? 1.0 : 0.0;
            const crouchTarget = mode.isCrouching ? 1.0 : 0.0;
            const slideTarget = mode.isSliding ? 1.0 : 0.0;

            st.strideBlend = lerp(st.strideBlend, strideTarget, 1 - Math.exp(-12 * dt));
            st.crouchBlend = lerp(st.crouchBlend, crouchTarget, 1 - Math.exp(-13 * dt));
            st.slideBlend = lerp(st.slideBlend, slideTarget, 1 - Math.exp(-15 * dt));

            // 步頻：後退以較快頻率小步探步，坐低戰術蹲行平穩滾動，前進如戰術貓步
            let cadence = 5.4 + clamp(mode.speed * 1.1, 0, 4.2);
            if (mode.isRetreating) {
                cadence *= GAIT_IK_CONFIG.backstepCadenceBoost;
            } else if (mode.isStrafing) {
                cadence *= 1.08;
            } else if (st.crouchBlend > 0.35) {
                cadence *= 0.88;
            }

            if (activeMove) {
                st.gaitPhase += cadence * dt;
            }

            const phase = st.gaitPhase;
            const sinP = Math.sin(phase);
            const cosP = Math.cos(phase);

            // 骨盆高度與左右微擺（坐低身姿如半坐空氣椅但脊椎挺直；移動時消除滑步）
            const pelvisDrop =
                GAIT_IK_CONFIG.crouchPelvisDrop * st.crouchBlend +
                GAIT_IK_CONFIG.slidePelvisDrop * st.slideBlend;

            const stepBob = activeMove
                ? Math.abs(sinP) * GAIT_IK_CONFIG.pelvisBobAmp * (1.0 - 0.55 * st.crouchBlend) * st.strideBlend
                : 0;

            const pelvisSwayYaw = sinP * GAIT_IK_CONFIG.pelvisSwayYaw * st.strideBlend;
            const pelvisSwayRoll = -cosP * GAIT_IK_CONFIG.pelvisSwayRoll * st.strideBlend;

            if (soldier.bodyPivot) {
                // 前進略微前傾，後退重心壓後並背微拱，坐低身姿保持脊椎挺直
                let spinePitch = 0;
                if (mode.isAdvancing) {
                    spinePitch = lerp(0.03, 0.12, st.strideBlend) * (1.0 - 0.65 * st.crouchBlend);
                } else if (mode.isRetreating) {
                    spinePitch = lerp(-0.02, -0.11, st.strideBlend) * (1.0 - 0.5 * st.crouchBlend);
                }

                // 橫向拼步時骨盆/下身向側向微轉以配合側跨跟進，同時保持上半身鎖定
                const crabYaw = mode.isStrafing
                    ? clamp(mode.rightSpeed * 0.14, -0.22, 0.22) * st.strideBlend
                    : 0;

                soldier.bodyPivot.position.x = lerp(
                    soldier.bodyPivot.position.x,
                    st.flinchX + cosP * 0.015 * st.strideBlend,
                    1 - Math.exp(-14 * dt)
                );
                soldier.bodyPivot.position.y = lerp(
                    soldier.bodyPivot.position.y,
                    pelvisDrop - stepBob + st.flinchY,
                    1 - Math.exp(-14 * dt)
                );
                soldier.bodyPivot.position.z = lerp(
                    soldier.bodyPivot.position.z,
                    st.flinchZ + st.inertialLeanZ * 0.25,
                    1 - Math.exp(-14 * dt)
                );

                soldier.bodyPivot.rotation.x = lerp(
                    soldier.bodyPivot.rotation.x,
                    spinePitch + 0.34 * st.slideBlend + st.flinchPitch * 0.45,
                    1 - Math.exp(-13 * dt)
                );
                soldier.bodyPivot.rotation.y = lerp(
                    soldier.bodyPivot.rotation.y,
                    pelvisSwayYaw + crabYaw,
                    1 - Math.exp(-13 * dt)
                );
                soldier.bodyPivot.rotation.z = lerp(
                    soldier.bodyPivot.rotation.z,
                    pelvisSwayRoll + st.flinchRoll * 0.5,
                    1 - Math.exp(-13 * dt)
                );
            }

            // 雙腿屈伸緩衝（腳跟觸地 / 腳掌滾動 / 腳尖蹬離；後退交替向後探步；橫向拼步側跨併攏）
            const kneeBendBase = 0.14 + 0.72 * st.crouchBlend;
            const strideScale = mode.isRetreating
                ? GAIT_IK_CONFIG.backstepStrideScale
                : (st.crouchBlend > 0.35 ? 0.68 : 1.0);

            if (st.slideBlend > 0.25) {
                if (soldier.leftLegPivot) {
                    soldier.leftLegPivot.rotation.x = lerp(soldier.leftLegPivot.rotation.x, -0.35 * st.slideBlend, 1 - Math.exp(-14 * dt));
                    soldier.leftLegPivot.rotation.z = lerp(soldier.leftLegPivot.rotation.z, 0, 1 - Math.exp(-14 * dt));
                }
                if (soldier.rightLegPivot) {
                    soldier.rightLegPivot.rotation.x = lerp(soldier.rightLegPivot.rotation.x, -0.85 * st.slideBlend, 1 - Math.exp(-14 * dt));
                    soldier.rightLegPivot.rotation.z = lerp(soldier.rightLegPivot.rotation.z, 0, 1 - Math.exp(-14 * dt));
                }
                return;
            }

            let leftLegX = -kneeBendBase;
            let rightLegX = -kneeBendBase;
            let leftLegZ = 0;
            let rightLegZ = 0;

            if (activeMove) {
                if (mode.isStrafing) {
                    // 橫向拼步：一腳向側跨出發力、另一腳跟進併攏，雙膝保持深蹲彈性
                    const dirSign = mode.rightSpeed >= 0 ? 1 : -1;
                    const leadWave = Math.max(0, sinP);
                    const followWave = Math.max(0, -sinP);

                    if (dirSign > 0) {
                        rightLegZ = -GAIT_IK_CONFIG.crabStrideAmp * leadWave * st.strideBlend;
                        leftLegZ = -GAIT_IK_CONFIG.crabStrideAmp * 0.65 * followWave * st.strideBlend;
                    } else {
                        leftLegZ = GAIT_IK_CONFIG.crabStrideAmp * leadWave * st.strideBlend;
                        rightLegZ = GAIT_IK_CONFIG.crabStrideAmp * 0.65 * followWave * st.strideBlend;
                    }
                    leftLegX = -(kneeBendBase + Math.abs(cosP) * 0.22 * st.strideBlend);
                    rightLegX = -(kneeBendBase + Math.abs(sinP) * 0.22 * st.strideBlend);
                } else if (mode.isRetreating) {
                    // 後退：頻率較快、步幅較小的交替向後探步（前腳掌輕觸確認落點再承重）
                    const stepAmp = clamp(mode.speed * 0.14, 0.14, 0.42) * strideScale;
                    const lProbe = Math.max(0, -sinP);
                    const rProbe = Math.max(0, sinP);
                    leftLegX = -(kneeBendBase * 0.85 + sinP * stepAmp * st.strideBlend - lProbe * 0.12);
                    rightLegX = -(kneeBendBase * 0.85 - sinP * stepAmp * st.strideBlend - rProbe * 0.12);
                } else {
                    // 前進與一般移動：雙膝微彎吸震、腳跟觸地 -> 滾動 -> 腳尖蹬離
                    const stepAmp = clamp(mode.speed * 0.16, 0.16, 0.56) * strideScale;
                    const lLift = Math.max(0, sinP) * 0.24 * st.strideBlend;
                    const rLift = Math.max(0, -sinP) * 0.24 * st.strideBlend;
                    leftLegX = -(kneeBendBase + sinP * stepAmp * st.strideBlend + lLift);
                    rightLegX = -(kneeBendBase - sinP * stepAmp * st.strideBlend + rLift);
                }
            }

            const legAlpha = 1 - Math.exp(-15 * dt);
            if (soldier.leftLegPivot) {
                soldier.leftLegPivot.rotation.x = lerp(soldier.leftLegPivot.rotation.x, leftLegX, legAlpha);
                soldier.leftLegPivot.rotation.z = lerp(soldier.leftLegPivot.rotation.z, leftLegZ, legAlpha);
            }
            if (soldier.rightLegPivot) {
                soldier.rightLegPivot.rotation.x = lerp(soldier.rightLegPivot.rotation.x, rightLegX, legAlpha);
                soldier.rightLegPivot.rotation.z = lerp(soldier.rightLegPivot.rotation.z, rightLegZ, legAlpha);
            }
        }

        _updateUpperBodyAndArmsIK(THREE, soldier, st, dt, ctx, mode) {
            const hasTarget = Boolean(ctx.hasTarget && ctx.aimTarget);
            const pos = soldier.position || (soldier.rootGroup && soldier.rootGroup.position) || null;
            const baseYaw = soldier.rootGroup && soldier.rootGroup.rotation
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0);

            let desiredTorsoYaw = 0;
            let desiredHeadYaw = 0;
            let desiredPitch = 0;

            if (hasTarget && pos) {
                const shoulderX = pos.x;
                const shoulderY = (typeof pos.y === 'number' ? pos.y : 0) +
                    (mode.isCrouching ? 1.03 : 1.38) -
                    GAIT_IK_CONFIG.slidePelvisDrop * st.slideBlend;
                const shoulderZ = pos.z;

                const dx = ctx.aimTarget.x - shoulderX;
                const dy = ctx.aimTarget.y - shoulderY;
                const dz = ctx.aimTarget.z - shoulderZ;
                const horizDist = Math.max(0.05, Math.hypot(dx, dz));

                const worldYawToTarget = Math.atan2(-dx, -dz);
                const relYaw = normalizeAngle(worldYawToTarget - baseYaw);

                desiredTorsoYaw = clamp(relYaw * 0.68, -GAIT_IK_CONFIG.maxTorsoYaw, GAIT_IK_CONFIG.maxTorsoYaw);
                desiredHeadYaw = clamp(relYaw - desiredTorsoYaw, -GAIT_IK_CONFIG.maxHeadYaw, GAIT_IK_CONFIG.maxHeadYaw);
                desiredPitch = clamp(Math.atan2(dy, horizDist), GAIT_IK_CONFIG.minAimPitch, GAIT_IK_CONFIG.maxAimPitch);
            }

            const aimAlpha = 1 - Math.exp(-GAIT_IK_CONFIG.aimSmoothSpeed * dt);
            st.torsoYaw = lerpAngle(st.torsoYaw, desiredTorsoYaw, aimAlpha);
            st.headYaw = lerpAngle(st.headYaw, desiredHeadYaw, aimAlpha);
            st.aimPitch = lerp(st.aimPitch, desiredPitch, aimAlpha);
            st.torsoPitch = lerp(st.torsoPitch, desiredPitch * GAIT_IK_CONFIG.torsoPitchRatio, aimAlpha);
            st.headPitch = lerp(st.headPitch, desiredPitch * GAIT_IK_CONFIG.headPitchRatio, aimAlpha);

            // 橫向拼步時腰與胸腔產生精準反向扭轉，讓雙肩與槍口鎖定目標
            const bodyPivotYaw = soldier.bodyPivot && soldier.bodyPivot.rotation ? soldier.bodyPivot.rotation.y : 0;
            const counterCrabYaw = -bodyPivotYaw * 0.85;

            // 後退時背部微拱以維持平衡
            const backArchPitch = mode.isRetreating ? -0.07 * st.strideBlend : 0;

            const effTorsoYaw = clamp(
                st.torsoYaw + counterCrabYaw + st.flinchYaw * 0.65,
                -Math.PI * 0.65,
                Math.PI * 0.65
            );
            const effTorsoPitch = clamp(
                st.torsoPitch + backArchPitch - st.flinchPitch * 0.55 - st.fireKick * 0.25,
                -0.85,
                0.85
            );

            if (soldier.torsoMesh) {
                soldier.torsoMesh.rotation.y = effTorsoYaw;
                soldier.torsoMesh.rotation.x = effTorsoPitch;
                soldier.torsoMesh.rotation.z = st.flinchRoll * 0.45;
            }

            if (soldier.headGroup) {
                soldier.headGroup.rotation.y = clamp(
                    st.torsoYaw + st.headYaw + st.flinchYaw * 0.35,
                    -Math.PI * 0.75,
                    Math.PI * 0.75
                );
                soldier.headGroup.rotation.x = clamp(st.headPitch - st.flinchPitch * 0.65, -0.95, 0.95);
                soldier.headGroup.rotation.z = st.flinchRoll * 0.65;
            }

            if (!soldier.bodyPivot || !soldier.rightArmPivot || !soldier.leftArmPivot) {
                return;
            }

            // 上臂與肩關節承擔槍械重量與步伐慣性微幅起伏；坐低身姿時上臂夾緊肋骨
            const stepWeightBob = Math.sin(st.gaitPhase * 2.0) * GAIT_IK_CONFIG.shoulderBobScale * st.strideBlend;
            const ribTuckIn = 0.032 * st.crouchBlend;

            if (!soldier.rightArmPivot.userData._basePos) {
                soldier.rightArmPivot.userData._basePos = soldier.rightArmPivot.position.clone();
            }
            if (!soldier.leftArmPivot.userData._basePos) {
                soldier.leftArmPivot.userData._basePos = soldier.leftArmPivot.position.clone();
            }

            const rBase = soldier.rightArmPivot.userData._basePos;
            const lBase = soldier.leftArmPivot.userData._basePos;

            soldier.rightArmPivot.position.x = rBase.x - ribTuckIn;
            soldier.rightArmPivot.position.y = rBase.y + stepWeightBob - st.fireKick * 0.025;
            soldier.rightArmPivot.position.z = rBase.z + st.fireKick * 0.02;

            soldier.leftArmPivot.position.x = lBase.x + ribTuckIn;
            soldier.leftArmPivot.position.y = lBase.y + stepWeightBob * 0.9 - st.fireKick * 0.02;
            soldier.leftArmPivot.position.z = lBase.z + st.fireKick * 0.015;

            // 前臂與手腕維持高穩定與剛性，確保槍口穩固指向目標，並帶慢半拍慣性回彈
            const pitchLift = -st.aimPitch;
            const recoilLift = st.fireKick * 0.85 + st.flinchPitch * 0.45;
            const steadyPitch = pitchLift - recoilLift * 0.65 + st.forearmLagPitch * 0.45;
            const steadyYaw = -0.05 + st.torsoYaw * 0.35 + st.forearmLagYaw * 0.4;

            if (soldier.weaponHoldGroup) {
                soldier.weaponHoldGroup.position.y = lerp(
                    soldier.weaponHoldGroup.position.y,
                    1.345 + Math.sin(pitchLift) * 0.14 + recoilLift * 0.07 + stepWeightBob * 0.35,
                    1 - Math.exp(-18 * dt)
                );
                soldier.weaponHoldGroup.rotation.x = lerp(
                    soldier.weaponHoldGroup.rotation.x,
                    steadyPitch,
                    1 - Math.exp(-18 * dt)
                );
                soldier.weaponHoldGroup.rotation.y = lerp(
                    soldier.weaponHoldGroup.rotation.y,
                    steadyYaw,
                    1 - Math.exp(-18 * dt)
                );
                soldier.weaponHoldGroup.rotation.z = lerp(
                    soldier.weaponHoldGroup.rotation.z,
                    0.02 + st.flinchRoll * 0.4,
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

            // 右臂 Two-Bone IK + 手掌連接至握把
            const rParts = resolveArmHierarchy(soldier.rightArmPivot);
            if (rParts.upper) {
                const rSolved = solveTwoBoneArmIK(
                    THREE,
                    soldier.rightArmPivot.position,
                    rGripLocal,
                    GAIT_IK_CONFIG.upperArmLen,
                    GAIT_IK_CONFIG.foreArmLen,
                    new THREE.Vector3(0.45, -0.75, 0.25)
                );
                connectHandToForearmAndTarget(
                    THREE,
                    soldier.rightArmPivot,
                    rParts,
                    rSolved,
                    rGripLocal,
                    GAIT_IK_CONFIG.foreArmLen
                );
            }

            // 左臂 Two-Bone IK + 手掌連接至護木
            const lParts = resolveArmHierarchy(soldier.leftArmPivot);
            if (lParts.upper) {
                const lSolved = solveTwoBoneArmIK(
                    THREE,
                    soldier.leftArmPivot.position,
                    lHandguardLocal,
                    GAIT_IK_CONFIG.upperArmLen,
                    GAIT_IK_CONFIG.foreArmLen,
                    new THREE.Vector3(-0.25, -0.85, -0.20)
                );
                connectHandToForearmAndTarget(
                    THREE,
                    soldier.leftArmPivot,
                    lParts,
                    lSolved,
                    lHandguardLocal,
                    GAIT_IK_CONFIG.foreArmLen
                );
            }
        }

        updateSoldier(soldier, deltaTime, ikCtx) {
            const THREE = global.THREE;
            if (!THREE || !soldier || !soldier.alive || !soldier.rootGroup) {
                return;
            }
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const ctx = ikCtx || {};
            const st = this._getState(soldier.id);

            this._updateDynamicsAndInertia(soldier, st, dt, ctx);
            const mode = this._classifyMovementMode(soldier, st, ctx);
            this._updateLowerBodyGait(soldier, st, dt, mode);
            this._updateUpperBodyAndArmsIK(THREE, soldier, st, dt, ctx, mode);
        }

        updateBatch(deltaTime, contextsByIdOrList) {
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') {
                return;
            }
            const soldiers = this.soldierManager.getAllSoldiers();
            const isMap = contextsByIdOrList && typeof contextsByIdOrList.get === 'function';
            const isArray = Array.isArray(contextsByIdOrList);

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || !s.alive) continue;
                let ctx = null;
                if (isMap) {
                    ctx = contextsByIdOrList.get(s.id) || null;
                } else if (isArray) {
                    ctx = contextsByIdOrList.find((c) => c && (c.id === s.id || c.soldierId === s.id)) || null;
                }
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
            this._states.clear();
            this.initialized = false;
        }
    }

    const instance = new EnemyUpperLowerIK();
    const moduleExport = {
        EnemyUpperLowerIKClass: EnemyUpperLowerIK,
        instance: instance,
        UPPER_LOWER_IK_CONFIG: GAIT_IK_CONFIG
    };

    TacticalWarfare.EnemyUpperLowerIK = instance;
    TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);

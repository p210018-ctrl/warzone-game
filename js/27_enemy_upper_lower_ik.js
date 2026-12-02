/**
 * ============================================================================
 * 27_enemy_upper_lower_ik.js
 * 敵軍骨骼關節解耦、手掌前臂嚴格連接、戰術步態/蹲行/螃蟹步與非打斷受擊回饋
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
        // 瞄準與上半身轉向限制
        maxTorsoYaw: 0.85,
        maxHeadYaw: 0.56,
        minAimPitch: -0.75,
        maxAimPitch: 0.75,
        torsoPitchRatio: 0.22,
        headPitchRatio: 0.68,
        aimSmoothSpeed: 15.0,

        // 肢體尺寸與關節解耦慣性
        upperArmLen: 0.25,
        foreArmLen: 0.23,
        maxLimbOffsetFromPivot: 0.42,
        shoulderWeightBobAmp: 0.024,
        forearmLagSpeed: 8.5,
        forearmLagDecay: 12.0,

        // 下半身與戰術步態
        pelvisSwayYaw: 0.085,
        pelvisSwayRoll: 0.065,
        pelvisStepBobAmp: 0.032,
        crouchPelvisDrop: -0.36,
        slidePelvisDrop: -0.22,
        crabStepAmp: 0.42,
        backstepCadenceBoost: 1.28,
        backstepStrideScale: 0.68,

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
        const minReach = Math.max(0.03, Math.abs(len1 - len2) + 0.025);
        const maxReach = Math.max(minReach + 0.03, (len1 + len2) * 0.99);
        const dist = clamp(rawDist, minReach, maxReach);

        const dir = rawDist > 1e-6
            ? toTarget.clone().multiplyScalar(1 / rawDist)
            : new THREE.Vector3(0, 0, -1);

        const cosA = clamp(
            (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist),
            -1,
            1
        );
        const shoulderAngle = Math.acos(cosA);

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
     * 找出手臂階層中的上臂、前臂與手掌/手腕節點
     */
    function resolveArmHierarchy(pivot) {
        if (!pivot) {
            return { upper: null, fore: null, hand: null };
        }

        let upper = pivot.upperArm || pivot.upperGroup || null;
        let fore = pivot.foreArm || pivot.lowerArm || pivot.forearmGroup || null;
        let hand = pivot.handGroup || pivot.handMesh || pivot.wristGroup || null;

        if ((!upper || !fore || !hand) && Array.isArray(pivot.children)) {
            const directChildren = [];
            for (let i = 0; i < pivot.children.length; i = i + 1) {
                const ch = pivot.children[i];
                if (!ch || (ch.userData && ch.userData.isIkIgnore)) continue;
                directChildren.push(ch);
            }

            if (!upper && directChildren[0]) {
                upper = directChildren[0];
            }

            if (upper && Array.isArray(upper.children)) {
                for (let j = 0; j < upper.children.length; j = j + 1) {
                    const uChild = upper.children[j];
                    if (!uChild || (uChild.userData && uChild.userData.isIkIgnore)) continue;
                    const name = String(uChild.name || '').toLowerCase();
                    if (!fore && (name.indexOf('fore') !== -1 || name.indexOf('lower') !== -1 || name.indexOf('elbow') !== -1)) {
                        fore = uChild;
                    } else if (!hand && (name.indexOf('hand') !== -1 || name.indexOf('palm') !== -1 || name.indexOf('wrist') !== -1)) {
                        hand = uChild;
                    }
                }
                if (!fore && directChildren[1]) {
                    fore = directChildren[1];
                }
            }

            if (!hand && fore && Array.isArray(fore.children)) {
                for (let k = 0; k < fore.children.length; k = k + 1) {
                    const fChild = fore.children[k];
                    if (!fChild || (fChild.userData && fChild.userData.isIkIgnore)) continue;
                    const fName = String(fChild.name || '').toLowerCase();
                    if (fName.indexOf('hand') !== -1 || fName.indexOf('palm') !== -1 || fName.indexOf('wrist') !== -1) {
                        hand = fChild;
                        break;
                    }
                }
                if (!hand && fore.children.length > 0) {
                    hand = fore.children[fore.children.length - 1];
                }
            }

            if (!hand) {
                for (let m = 0; m < directChildren.length; m = m + 1) {
                    const candidate = directChildren[m];
                    if (candidate !== upper && candidate !== fore) {
                        const cName = String(candidate.name || '').toLowerCase();
                        if (cName.indexOf('hand') !== -1 || cName.indexOf('palm') !== -1 || cName.indexOf('wrist') !== -1) {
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
     * 安全地將上臂、前臂與手掌連接在一起，嚴格限制位移範圍防止飛天脫節
     */
    function applyConnectedArmIK(THREE, pivot, parts, solved, handTargetInPivot) {
        if (!pivot || !parts || !parts.upper) return;

        const downVec = new THREE.Vector3(0, -1, 0);
        const upperLen = GAIT_IK_CONFIG.upperArmLen;
        const foreLen = GAIT_IK_CONFIG.foreArmLen;
        const maxClampRadius = GAIT_IK_CONFIG.maxLimbOffsetFromPivot;

        // 1. 上臂方向更新
        parts.upper.quaternion.setFromUnitVectors(downVec, solved.upperDir);
        parts.upper.updateMatrixWorld(true);

        // 2. 前臂連接到上臂末端（手肘位置）
        const elbowInPivot = pivot.worldToLocal(
            parts.upper.localToWorld(new THREE.Vector3(0, -upperLen, 0))
        );
        elbowInPivot.clampLength(0, maxClampRadius);

        if (parts.fore) {
            if (parts.fore.parent !== pivot) {
                parts.fore.position.copy(elbowInPivot);
            }
            const foreVec = new THREE.Vector3().subVectors(solved.targetPos, elbowInPivot);
            if (foreVec.lengthSq() < 1e-6) {
                foreVec.copy(solved.foreDir);
            } else {
                foreVec.normalize();
            }

            if (parts.fore.parent === pivot) {
                parts.fore.quaternion.setFromUnitVectors(downVec, foreVec);
            } else {
                const worldDir = pivot.localToWorld(foreVec.clone())
                    .sub(pivot.localToWorld(elbowInPivot.clone()))
                    .normalize();
                const parentOriginWorld = parts.fore.parent
                    ? parts.fore.parent.localToWorld(new THREE.Vector3(0, 0, 0))
                    : new THREE.Vector3(0, 0, 0);
                const localDir = parts.fore.parent
                    ? parts.fore.parent.worldToLocal(parentOriginWorld.clone().add(worldDir))
                        .sub(parts.fore.parent.worldToLocal(parentOriginWorld))
                        .normalize()
                    : worldDir;
                parts.fore.quaternion.setFromUnitVectors(downVec, localDir);
            }
            parts.fore.updateMatrixWorld(true);
        }

        // 3. 手掌緊貼前臂末端（手腕位置），避免手掌飛走
        if (parts.hand) {
            const wristFromFore = parts.fore
                ? pivot.worldToLocal(parts.fore.localToWorld(new THREE.Vector3(0, -foreLen, 0)))
                : solved.targetPos.clone();

            const clampedTarget = handTargetInPivot
                ? handTargetInPivot.clone().clampLength(0, maxClampRadius)
                : wristFromFore;

            // 手腕 anchor 以 wristFromFore 為主，並向握把/護木微幅靠攏，確保不脫離前臂
            const wristAnchor = wristFromFore.clone().lerp(clampedTarget, 0.35);
            wristAnchor.clampLength(0, maxClampRadius);

            if (parts.hand.parent === parts.fore) {
                const localPos = parts.fore.worldToLocal(pivot.localToWorld(wristAnchor.clone()));
                localPos.clampLength(0, foreLen * 1.15);
                parts.hand.position.copy(localPos);

                const aimTargetInFore = parts.fore.worldToLocal(pivot.localToWorld(clampedTarget.clone()));
                const aimDir = aimTargetInFore.sub(localPos);
                if (aimDir.lengthSq() > 1e-6) {
                    aimDir.normalize();
                    parts.hand.quaternion.setFromUnitVectors(downVec, aimDir);
                }
            } else if (parts.hand.parent === parts.upper) {
                const localPos = parts.upper.worldToLocal(pivot.localToWorld(wristAnchor.clone()));
                localPos.clampLength(0, upperLen + foreLen * 0.5);
                parts.hand.position.copy(localPos);
            } else if (parts.hand.parent === pivot) {
                parts.hand.position.copy(wristAnchor);
                const aimDir = clampedTarget.clone().sub(wristAnchor);
                if (aimDir.lengthSq() > 1e-6) {
                    aimDir.normalize();
                    parts.hand.quaternion.setFromUnitVectors(downVec, aimDir);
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
                    prevVx: 0,
                    prevVz: 0,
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
            st.forearmLagPitch = clamp(st.forearmLagPitch + 0.16, -0.35, 0.35);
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

        _updateDynamics(soldier, st, dt, ctx) {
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

            const ax = (vx - st.prevVx) / Math.max(dt, 0.008);
            const az = (vz - st.prevVz) / Math.max(dt, 0.008);
            st.prevVx = vx;
            st.prevVz = vz;

            // 急停或變向時，前臂比上臂慢半拍產生細微慣性回彈
            const lagAlpha = 1 - Math.exp(-GAIT_IK_CONFIG.forearmLagSpeed * dt);
            const targetLagPitch = clamp(-az * 0.016 + st.fireKick * 0.35, -0.22, 0.24);
            const targetLagYaw = clamp(-ax * 0.015, -0.22, 0.22);
            st.forearmLagPitch = lerp(st.forearmLagPitch, targetLagPitch, lagAlpha);
            st.forearmLagYaw = lerp(st.forearmLagYaw, targetLagYaw, lagAlpha);
        }

        _classifyMovement(soldier, st, ctx) {
            const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
            const vx = vel && typeof vel.x === 'number' ? vel.x : 0;
            const vz = vel && typeof vel.z === 'number' ? vel.z : 0;
            const horizSpeed = Math.hypot(vx, vz);
            const rawSpeed = typeof ctx.moveSpeed === 'number' && ctx.moveSpeed > 0 ? ctx.moveSpeed : horizSpeed;

            const isCrouching = Boolean(ctx.isCrouching || soldier.isCrouching);
            const isSliding = Boolean(ctx.isSliding);

            const baseYaw = soldier.rootGroup && soldier.rootGroup.rotation
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0);

            let fwdSpeed = 0;
            let rightSpeed = 0;
            if (horizSpeed > 0.14) {
                const fwdX = -Math.sin(baseYaw);
                const fwdZ = -Math.cos(baseYaw);
                const rightX = Math.cos(baseYaw);
                const rightZ = -Math.sin(baseYaw);
                fwdSpeed = vx * fwdX + vz * fwdZ;
                rightSpeed = vx * rightX + vz * rightZ;
            } else if (rawSpeed > 0.14) {
                fwdSpeed = rawSpeed;
            }

            const absFwd = Math.abs(fwdSpeed);
            const absRight = Math.abs(rightSpeed);
            const isStrafing = absRight > Math.max(0.24, absFwd * 0.72);
            const isRetreating = !isStrafing && fwdSpeed < -0.18;
            const isAdvancing = !isStrafing && !isRetreating && (fwdSpeed > 0.18 || rawSpeed > 0.18);

            return {
                speed: Math.max(rawSpeed, horizSpeed),
                fwdSpeed: fwdSpeed,
                rightSpeed: rightSpeed,
                isCrouching: isCrouching,
                isSliding: isSliding,
                isStrafing: isStrafing,
                isRetreating: isRetreating,
                isAdvancing: isAdvancing
            };
        }

        _updateLowerBody(soldier, st, dt, mode) {
            const moving = mode.speed > 0.14 || mode.isSliding;
            st.strideBlend = lerp(st.strideBlend, moving ? 1.0 : 0.0, 1 - Math.exp(-12 * dt));
            st.crouchBlend = lerp(st.crouchBlend, mode.isCrouching ? 1.0 : 0.0, 1 - Math.exp(-13 * dt));
            st.slideBlend = lerp(st.slideBlend, mode.isSliding ? 1.0 : 0.0, 1 - Math.exp(-15 * dt));

            // 步頻：後退以較快頻率小步探步，坐低戰術蹲行平穩滾動，前進如戰術貓步
            let cadence = 5.6 + clamp(mode.speed * 1.15, 0, 4.2);
            if (mode.isRetreating) {
                cadence *= GAIT_IK_CONFIG.backstepCadenceBoost;
            } else if (mode.isStrafing) {
                cadence *= 1.12;
            } else if (st.crouchBlend > 0.35) {
                cadence *= 0.9;
            }

            if (moving) {
                st.gaitPhase += cadence * dt;
            }

            const p = st.gaitPhase;
            const sinP = Math.sin(p);
            const cosP = Math.cos(p);

            // 骨盆下沉：坐低身姿如半坐空氣椅但脊椎挺直；步態垂直緩衝與左右擺動
            const pelvisDrop =
                GAIT_IK_CONFIG.crouchPelvisDrop * st.crouchBlend +
                GAIT_IK_CONFIG.slidePelvisDrop * st.slideBlend;

            const stepBob = moving
                ? Math.abs(sinP) * GAIT_IK_CONFIG.pelvisStepBobAmp * (1.0 - 0.58 * st.crouchBlend) * st.strideBlend
                : 0;

            const pelvisSwayYaw = sinP * GAIT_IK_CONFIG.pelvisSwayYaw * st.strideBlend;
            const pelvisSwayRoll = -cosP * GAIT_IK_CONFIG.pelvisSwayRoll * st.strideBlend;

            if (soldier.bodyPivot) {
                let posturePitch = 0;
                if (mode.isAdvancing) {
                    // 前進侵略性前傾重心（坐低蹲行時保持脊椎挺直）
                    posturePitch = lerp(0.04, 0.14, st.strideBlend) * (1.0 - 0.7 * st.crouchBlend);
                } else if (mode.isRetreating) {
                    // 後退重心壓後、背微拱以維持平衡
                    posturePitch = lerp(-0.03, -0.12, st.strideBlend) * (1.0 - 0.55 * st.crouchBlend);
                }

                // 橫向拼步：骨盆側向發力配合，隨後由上半身精準反向扭轉鎖定目標
                const crabPelvisYaw = mode.isStrafing
                    ? clamp(mode.rightSpeed * 0.18, -0.26, 0.26) * st.strideBlend
                    : 0;

                soldier.bodyPivot.position.x = lerp(
                    soldier.bodyPivot.position.x,
                    st.flinchX + cosP * 0.018 * st.strideBlend,
                    1 - Math.exp(-14 * dt)
                );
                soldier.bodyPivot.position.y = lerp(
                    soldier.bodyPivot.position.y,
                    pelvisDrop - stepBob + st.flinchY,
                    1 - Math.exp(-14 * dt)
                );
                soldier.bodyPivot.position.z = lerp(
                    soldier.bodyPivot.position.z,
                    st.flinchZ,
                    1 - Math.exp(-14 * dt)
                );

                soldier.bodyPivot.rotation.x = lerp(
                    soldier.bodyPivot.rotation.x,
                    posturePitch + 0.34 * st.slideBlend + st.flinchPitch * 0.45,
                    1 - Math.exp(-13 * dt)
                );
                soldier.bodyPivot.rotation.y = lerp(
                    soldier.bodyPivot.rotation.y,
                    pelvisSwayYaw + crabPelvisYaw,
                    1 - Math.exp(-13 * dt)
                );
                soldier.bodyPivot.rotation.z = lerp(
                    soldier.bodyPivot.rotation.z,
                    pelvisSwayRoll + st.flinchRoll * 0.5,
                    1 - Math.exp(-13 * dt)
                );
            }

            // 雙腿屈伸緩衝：腳跟觸地 / 腳掌滾動 / 腳尖蹬離；後退交替向後探步；橫向拼步側跨併攏
            const kneeBendBase = 0.16 + 0.76 * st.crouchBlend;
            const strideScale = mode.isRetreating
                ? GAIT_IK_CONFIG.backstepStrideScale
                : (st.crouchBlend > 0.35 ? 0.65 : 1.0);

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

            if (moving) {
                if (mode.isStrafing) {
                    // 橫向拼步：一腳向側跨出發力、另一腳跟進併攏，雙膝保持深蹲彈性
                    const dirSign = mode.rightSpeed >= 0 ? 1 : -1;
                    const leadWave = Math.max(0, sinP);
                    const followWave = Math.max(0, -sinP);

                    if (dirSign > 0) {
                        rightLegZ = -GAIT_IK_CONFIG.crabStepAmp * leadWave * st.strideBlend;
                        leftLegZ = -GAIT_IK_CONFIG.crabStepAmp * 0.68 * followWave * st.strideBlend;
                    } else {
                        leftLegZ = GAIT_IK_CONFIG.crabStepAmp * leadWave * st.strideBlend;
                        rightLegZ = GAIT_IK_CONFIG.crabStepAmp * 0.68 * followWave * st.strideBlend;
                    }
                    leftLegX = -(kneeBendBase + Math.abs(cosP) * 0.24 * st.strideBlend);
                    rightLegX = -(kneeBendBase + Math.abs(sinP) * 0.24 * st.strideBlend);
                } else if (mode.isRetreating) {
                    // 後退：頻率較快、步幅較小的交替向後探步（前腳掌先輕觸確認落點再承重）
                    const stepAmp = clamp(mode.speed * 0.14, 0.14, 0.42) * strideScale;
                    const lProbe = Math.max(0, -sinP);
                    const rProbe = Math.max(0, sinP);
                    leftLegX = -(kneeBendBase * 0.85 + sinP * stepAmp * st.strideBlend - lProbe * 0.14);
                    rightLegX = -(kneeBendBase * 0.85 - sinP * stepAmp * st.strideBlend - rProbe * 0.14);
                } else {
                    // 前進與一般移動：雙膝微彎吸震、腳跟觸地 -> 滾動 -> 腳尖蹬離
                    const stepAmp = clamp(mode.speed * 0.17, 0.18, 0.58) * strideScale;
                    const lRollLift = Math.max(0, sinP) * 0.26 * st.strideBlend;
                    const rRollLift = Math.max(0, -sinP) * 0.26 * st.strideBlend;
                    leftLegX = -(kneeBendBase + sinP * stepAmp * st.strideBlend + lRollLift);
                    rightLegX = -(kneeBendBase - sinP * stepAmp * st.strideBlend + rRollLift);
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
            const counterCrabYaw = -bodyPivotYaw * 0.9;

            // 後退時背部微拱以維持平衡
            const backArchPitch = mode.isRetreating ? -0.08 * st.strideBlend : 0;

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

            // 上臂與肩關節承擔槍重與步伐慣性微幅起伏；坐低身姿時上臂緊夾肋骨兩側
            const weightBob = Math.sin(st.gaitPhase * 2.0) * GAIT_IK_CONFIG.shoulderWeightBobAmp * st.strideBlend;
            const ribClampX = 0.036 * st.crouchBlend;

            if (!soldier.rightArmPivot.userData._basePos) {
                soldier.rightArmPivot.userData._basePos = soldier.rightArmPivot.position.clone();
            }
            if (!soldier.leftArmPivot.userData._basePos) {
                soldier.leftArmPivot.userData._basePos = soldier.leftArmPivot.position.clone();
            }

            const rBase = soldier.rightArmPivot.userData._basePos;
            const lBase = soldier.leftArmPivot.userData._basePos;

            soldier.rightArmPivot.position.x = rBase.x - ribClampX;
            soldier.rightArmPivot.position.y = rBase.y + weightBob - st.fireKick * 0.025;
            soldier.rightArmPivot.position.z = rBase.z + st.fireKick * 0.02;

            soldier.leftArmPivot.position.x = lBase.x + ribClampX;
            soldier.leftArmPivot.position.y = lBase.y + weightBob * 0.92 - st.fireKick * 0.02;
            soldier.leftArmPivot.position.z = lBase.z + st.fireKick * 0.015;

            // 前臂與手腕維持高穩定與剛性，確保槍口穩固指向目標，並在急停/變向慢半拍回彈
            const pitchLift = -st.aimPitch;
            const recoilLift = st.fireKick * 0.85 + st.flinchPitch * 0.45;
            const steadyPitch = pitchLift - recoilLift * 0.65 + st.forearmLagPitch * 0.45;
            const steadyYaw = -0.05 + st.torsoYaw * 0.32 + st.forearmLagYaw * 0.4;

            if (soldier.weaponHoldGroup) {
                soldier.weaponHoldGroup.position.y = lerp(
                    soldier.weaponHoldGroup.position.y,
                    1.345 + Math.sin(pitchLift) * 0.14 + recoilLift * 0.07 + weightBob * 0.25,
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
                    0.02 + st.flinchRoll * 0.35,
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
                applyConnectedArmIK(THREE, soldier.rightArmPivot, rParts, rSolved, rGripLocal);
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
                applyConnectedArmIK(THREE, soldier.leftArmPivot, lParts, lSolved, lHandguardLocal);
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

            this._updateDynamics(soldier, st, dt, ctx);
            const mode = this._classifyMovement(soldier, st, ctx);
            this._updateLowerBody(soldier, st, dt, mode);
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

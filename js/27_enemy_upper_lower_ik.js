/**
 * ============================================================================
 * 27_enemy_upper_lower_ik.js
 * 敵軍全身關節獨立解耦與戰術步態動作系統（大改重構版）
 *
 * 1. 優先對齊 26_enemy_soldier_mesh.js 既有上臂/前臂/手掌關節，維持持槍握點穩定
 * 2. 急停/變向/開火時前臂比上臂慢半拍的阻尼慣性回彈
 * 3. 大腿 -> 小腿 -> 腳踝三段屈伸與「腳跟觸地 -> 腳掌滾動 -> 腳尖蹬離」
 * 4. 骨盆垂直吸震、橫向重心轉移與速度步頻同步，降低滑步感
 * 5. 前進「戰術貓步」、後退「交替向後探步」、低重心「坐低身姿」、橫向「拼步」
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

    const IK_CONFIG = Object.freeze({
        // 瞄準與胸腔/頭部視線追蹤
        maxTorsoYaw: 0.78,
        maxHeadYaw: 0.56,
        minAimPitch: -0.68,
        maxAimPitch: 0.68,
        torsoPitchRatio: 0.16,
        headPitchRatio: 0.68,
        aimSmoothRate: 15.0,
        counterYawGain: 0.90,

        // 上臂 / 前臂 / 手腕 關節微調與慣性
        shoulderBaseY: 1.345,
        crouchShoulderBaseY: 1.02,
        upperArmPitchScale: 0.42,
        upperArmYawScale: 0.18,
        upperArmRollOut: 0.08,
        crouchUpperArmRollOut: 0.02,
        forearmPitchScale: 0.34,
        wristStabilizeGain: 0.48,
        upperBobAmp: 0.016,
        crouchBobScale: 0.35,
        forearmSpringStiffness: 62.0,
        forearmSpringDamping: 14.5,
        forearmReboundGain: 0.16,

        // 骨盆與低重心「坐低身姿」
        crouchPelvisDrop: -0.30,
        slidePelvisDrop: -0.22,
        pelvisVerticalBobAmp: 0.024,
        pelvisLateralSwayAmp: 0.018,
        pelvisYawSwayAmp: 0.065,
        pelvisRollSwayAmp: 0.048,

        // 前進「戰術貓步」、後退「交替向後探步」、橫向「拼步」
        forwardLeanPitch: 0.13,
        crouchSpineStraightenFactor: 0.75,
        backwardLeanPitch: -0.09,
        backwardSpineArchPitch: -0.06,
        backwardCadenceMultiplier: 1.28,
        backwardStrideScale: 0.62,
        crouchStrideScale: 0.60,
        crabStepLateralAmp: 0.24,
        crabStepCadenceMultiplier: 1.15,
        crabTorsoCounterYawScale: 0.88,

        // 三段腿部關節基準角度（與 26 模型的自然站姿/蹲姿匹配）
        kneeJointY: -0.365,
        ankleJointY: -0.345, // 相對 shinPivot（legPivot -0.365 - 0.345 = -0.71，對齊作戰靴根部）
        standingThighPitch: -0.06,
        standingShinPitch: 0.10,
        standingAnklePitch: -0.04,
        crouchThighPitch: -0.82,
        crouchShinPitch: 1.04,
        crouchAnklePitch: -0.22,

        // 開火後座與受擊硬直
        fireKickPitchImpulse: 0.14,
        fireKickDecay: 22.0,
        flinchDecay: 16.0,
        flinchPitchMax: 0.20,
        flinchYawMax: 0.16,
        flinchRollMax: 0.12
    });

    function clampNum(v, lo, hi) {
        if (typeof v !== 'number' || Number.isNaN(v)) return lo;
        if (v < lo) return lo;
        if (v > hi) return hi;
        return v;
    }

    function lerpNum(a, b, t) {
        return a + (b - a) * t;
    }

    function dampFactor(rate, dt) {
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

    function lerpAngle(cur, target, alpha) {
        const diff = wrapAngle(target - cur);
        return wrapAngle(cur + diff * alpha);
    }

    function smooth01(e0, e1, x) {
        const span = e1 - e0;
        if (Math.abs(span) < 1e-6) return x >= e1 ? 1.0 : 0.0;
        const t = clampNum((x - e0) / span, 0.0, 1.0);
        return t * t * (3.0 - 2.0 * t);
    }

    function findChildByNamePart(root, nameParts) {
        if (!root || !Array.isArray(root.children)) return null;
        for (let i = 0; i < root.children.length; i++) {
            const ch = root.children[i];
            if (!ch) continue;
            const n = String(ch.name || '').toLowerCase();
            for (let p = 0; p < nameParts.length; p++) {
                if (n.indexOf(nameParts[p]) !== -1) {
                    return ch;
                }
            }
            const deep = findChildByNamePart(ch, nameParts);
            if (deep) return deep;
        }
        return null;
    }

    /**
     * 解析手臂結構並記錄初始姿態，避免覆寫 26 已經對齊好的握槍角度
     */
    function resolveArmRig(armPivot) {
        if (!armPivot) {
            return { upperJoint: null, foreJoint: null, handJoint: null };
        }
        if (!armPivot.userData) armPivot.userData = {};
        if (armPivot.userData._ikArmRig) {
            return armPivot.userData._ikArmRig;
        }

        const upperJoint = findChildByNamePart(armPivot, ['upperjoint', 'upperarm', 'upper_arm']) || armPivot;
        const foreJoint = findChildByNamePart(armPivot, ['forearmjoint', 'forearm', 'fore_arm', 'lowerarm']) || null;
        const handJoint = findChildByNamePart(armPivot, ['handjoint', 'handmesh', 'hand']) || null;

        const rig = {
            upperJoint: upperJoint,
            foreJoint: foreJoint,
            handJoint: handJoint,
            baseUpperRot: {
                x: upperJoint.rotation.x,
                y: upperJoint.rotation.y,
                z: upperJoint.rotation.z
            },
            baseForeRot: foreJoint
                ? { x: foreJoint.rotation.x, y: foreJoint.rotation.y, z: foreJoint.rotation.z }
                : { x: 0, y: 0, z: 0 },
            baseHandRot: handJoint
                ? { x: handJoint.rotation.x, y: handJoint.rotation.y, z: handJoint.rotation.z }
                : { x: 0, y: 0, z: 0 }
        };

        armPivot.userData._ikArmRig = rig;
        return rig;
    }

    /**
     * 建立「大腿 -> 小腿 -> 腳踝/作戰靴」三段關節，相容 26_enemy_soldier_mesh.js 的節點配置
     */
    function resolveLegRig(THREE, legPivot) {
        if (!legPivot) {
            return { thighNode: null, shinNode: null, ankleNode: null };
        }
        if (!legPivot.userData) legPivot.userData = {};
        if (legPivot.userData._ikLegRig) {
            return legPivot.userData._ikLegRig;
        }

        if (!THREE) {
            return { thighNode: legPivot, shinNode: null, ankleNode: null };
        }

        const thighNode = new THREE.Group();
        thighNode.name = (legPivot.name || 'Leg') + '_IK_Thigh';

        const shinNode = new THREE.Group();
        shinNode.name = (legPivot.name || 'Leg') + '_IK_Shin';
        shinNode.position.set(0, IK_CONFIG.kneeJointY, 0);

        const ankleNode = new THREE.Group();
        ankleNode.name = (legPivot.name || 'Leg') + '_IK_Ankle';
        ankleNode.position.set(0, IK_CONFIG.ankleJointY, 0);

        const children = Array.isArray(legPivot.children) ? legPivot.children.slice() : [];
        for (let i = 0; i < children.length; i++) {
            const ch = children[i];
            if (!ch) continue;
            const n = String(ch.name || '').toLowerCase();
            const py = ch.position && typeof ch.position.y === 'number' ? ch.position.y : 0;

            legPivot.remove(ch);

            // 作戰靴組在 26 中位於 y = -0.71（或無 name 的靴子群組）
            if (py <= -0.58 || n.indexOf('boot') !== -1 || n.indexOf('foot') !== -1 || n.indexOf('ankle') !== -1) {
                ch.position.y = py - (IK_CONFIG.kneeJointY + IK_CONFIG.ankleJointY);
                ankleNode.add(ch);
            } else if (py <= -0.22 || n.indexOf('shin') !== -1 || n.indexOf('knee') !== -1) {
                ch.position.y = py - IK_CONFIG.kneeJointY;
                shinNode.add(ch);
            } else {
                thighNode.add(ch);
            }
        }

        shinNode.add(ankleNode);
        thighNode.add(shinNode);
        legPivot.add(thighNode);

        const rig = {
            thighNode: thighNode,
            shinNode: shinNode,
            ankleNode: ankleNode
        };
        legPivot.userData._ikLegRig = rig;
        return rig;
    }

    /**
     * 計算單腿步態相位：
     * [0.0, 0.5) 支撐相（腳跟觸地 -> 腳掌滾動 -> 腳尖蹬離）
     * [0.5, 1.0) 擺動相（抬腿 -> 前擺/後探 -> 準備著地）
     */
    function sampleLegGait(phaseRad) {
        const norm = (((phaseRad / (Math.PI * 2.0)) % 1.0) + 1.0) % 1.0;
        const isStance = norm < 0.5;
        const stanceT = isStance ? norm * 2.0 : 1.0;
        const swingT = !isStance ? (norm - 0.5) * 2.0 : 0.0;

        const heelStrike = 1.0 - smooth01(0.0, 0.30, stanceT);
        const footRoll = smooth01(0.18, 0.55, stanceT) * (1.0 - smooth01(0.65, 0.95, stanceT));
        const toePushOff = smooth01(0.62, 1.0, stanceT);

        const swingLift = Math.sin(swingT * Math.PI);
        const probeSettle = smooth01(0.60, 0.96, swingT);

        return {
            isStance: isStance,
            stanceT: stanceT,
            swingT: swingT,
            heelStrike: heelStrike,
            footRoll: footRoll,
            toePushOff: toePushOff,
            swingLift: swingLift,
            probeSettle: probeSettle
        };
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
                        const soldierId = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!soldierId) return;
                        const dmg = payload && typeof payload.damage === 'number' ? payload.damage : 25;
                        const intensity = clampNum(dmg / 50.0, 0.2, 1.25);
                        const dirX = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
                            ? clampNum(payload.hitDir.x, -1.0, 1.0)
                            : 0.0;
                        this.triggerHitFlinch(soldierId, intensity, dirX);
                    })
                );
            }

            if (Events.ENEMY_KILL) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_KILL, (payload) => {
                        const soldierId = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (soldierId) {
                            this._states.delete(soldierId);
                        }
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

        _getState(soldierId) {
            let st = this._states.get(soldierId);
            if (!st) {
                st = {
                    gaitPhase: Math.random() * Math.PI * 2.0,
                    moveBlend: 0.0,
                    crouchBlend: 0.0,
                    slideBlend: 0.0,
                    forwardBlend: 0.0,
                    backwardBlend: 0.0,
                    lateralBlend: 0.0,

                    torsoYaw: 0.0,
                    torsoPitch: 0.0,
                    headYaw: 0.0,
                    headPitch: 0.0,
                    aimPitch: 0.0,

                    prevVx: 0.0,
                    prevVz: 0.0,
                    accelX: 0.0,
                    accelZ: 0.0,

                    forearmOffsetPitch: 0.0,
                    forearmOffsetYaw: 0.0,
                    forearmVelPitch: 0.0,
                    forearmVelYaw: 0.0,

                    fireKick: 0.0,
                    flinchPitch: 0.0,
                    flinchYaw: 0.0,
                    flinchRoll: 0.0
                };
                this._states.set(soldierId, st);
            }
            return st;
        }

        triggerEnemyFireKick(soldierId) {
            if (!soldierId) return;
            const st = this._getState(soldierId);
            st.fireKick = clampNum(st.fireKick + IK_CONFIG.fireKickPitchImpulse, 0.0, 0.36);
            st.forearmVelPitch = clampNum(st.forearmVelPitch + 1.5, -3.5, 3.5);
        }

        triggerHitFlinch(soldierId, intensity, dirSign) {
            if (!soldierId) return;
            const st = this._getState(soldierId);
            const mag = clampNum(typeof intensity === 'number' ? intensity : 0.65, 0.15, 1.25);
            const side = typeof dirSign === 'number' ? clampNum(dirSign, -1.0, 1.0) : 0.0;

            st.flinchPitch = clampNum(
                st.flinchPitch + IK_CONFIG.flinchPitchMax * mag,
                -IK_CONFIG.flinchPitchMax,
                IK_CONFIG.flinchPitchMax
            );
            st.flinchYaw = clampNum(
                st.flinchYaw + side * IK_CONFIG.flinchYawMax * mag,
                -IK_CONFIG.flinchYawMax,
                IK_CONFIG.flinchYawMax
            );
            st.flinchRoll = clampNum(
                st.flinchRoll - side * IK_CONFIG.flinchRollMax * mag,
                -IK_CONFIG.flinchRollMax,
                IK_CONFIG.flinchRollMax
            );
        }

        _analyzeIntent(soldier, ctx) {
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

            const yaw = soldier.rootGroup && soldier.rootGroup.rotation && typeof soldier.rootGroup.rotation.y === 'number'
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

            let forwardSpeed = 0.0;
            let rightSpeed = 0.0;

            if (horizSpeed > 0.08) {
                const fwdX = -Math.sin(yaw);
                const fwdZ = -Math.cos(yaw);
                const rightX = Math.cos(yaw);
                const rightZ = -Math.sin(yaw);

                forwardSpeed = vx * fwdX + vz * fwdZ;
                rightSpeed = vx * rightX + vz * rightZ;
            } else if (speed > 0.08) {
                forwardSpeed = speed;
            }

            const isMoving = speed > 0.12 || isSliding;
            const isLateral = isMoving && Math.abs(rightSpeed) > Math.max(0.18, Math.abs(forwardSpeed) * 0.65);
            const isBackward = isMoving && !isLateral && forwardSpeed < -0.14;
            const isForward = isMoving && !isLateral && !isBackward;

            return {
                vx: vx,
                vz: vz,
                speed: speed,
                forwardSpeed: forwardSpeed,
                rightSpeed: rightSpeed,
                isMoving: isMoving,
                isForward: isForward,
                isBackward: isBackward,
                isLateral: isLateral,
                isCrouching: isCrouching,
                isSliding: isSliding
            };
        }

        _updateDynamics(st, dt, intent) {
            const safeDt = Math.max(0.006, dt);

            st.fireKick *= Math.exp(-IK_CONFIG.fireKickDecay * safeDt);
            const flinchDecay = Math.exp(-IK_CONFIG.flinchDecay * safeDt);
            st.flinchPitch *= flinchDecay;
            st.flinchYaw *= flinchDecay;
            st.flinchRoll *= flinchDecay;

            const rawAx = (intent.vx - st.prevVx) / safeDt;
            const rawAz = (intent.vz - st.prevVz) / safeDt;
            st.prevVx = intent.vx;
            st.prevVz = intent.vz;

            const accelAlpha = dampFactor(16.0, safeDt);
            st.accelX = lerpNum(st.accelX, rawAx, accelAlpha);
            st.accelZ = lerpNum(st.accelZ, rawAz, accelAlpha);

            // 前臂比上臂慢半拍的慣性回彈（二階彈簧阻尼）
            const targetPitch = clampNum(
                -st.accelZ * 0.018 + st.fireKick * IK_CONFIG.forearmReboundGain,
                -0.20,
                0.20
            );
            const targetYaw = clampNum(-st.accelX * 0.016, -0.18, 0.18);

            const fPitch = (targetPitch - st.forearmOffsetPitch) * IK_CONFIG.forearmSpringStiffness
                - st.forearmVelPitch * IK_CONFIG.forearmSpringDamping;
            const fYaw = (targetYaw - st.forearmOffsetYaw) * IK_CONFIG.forearmSpringStiffness
                - st.forearmVelYaw * IK_CONFIG.forearmSpringDamping;

            st.forearmVelPitch = clampNum(st.forearmVelPitch + fPitch * safeDt, -5.0, 5.0);
            st.forearmVelYaw = clampNum(st.forearmVelYaw + fYaw * safeDt, -5.0, 5.0);

            st.forearmOffsetPitch = clampNum(st.forearmOffsetPitch + st.forearmVelPitch * safeDt, -0.22, 0.22);
            st.forearmOffsetYaw = clampNum(st.forearmOffsetYaw + st.forearmVelYaw * safeDt, -0.20, 0.20);
        }

        _updatePelvisAndLegs(THREE, soldier, st, dt, intent) {
            const blendAlpha = dampFactor(12.0, dt);
            const fastAlpha = dampFactor(15.0, dt);

            st.moveBlend = lerpNum(st.moveBlend, intent.isMoving ? 1.0 : 0.0, blendAlpha);
            st.crouchBlend = lerpNum(st.crouchBlend, intent.isCrouching ? 1.0 : 0.0, blendAlpha);
            st.slideBlend = lerpNum(st.slideBlend, intent.isSliding ? 1.0 : 0.0, fastAlpha);
            st.forwardBlend = lerpNum(st.forwardBlend, intent.isForward ? 1.0 : 0.0, blendAlpha);
            st.backwardBlend = lerpNum(st.backwardBlend, intent.isBackward ? 1.0 : 0.0, blendAlpha);
            st.lateralBlend = lerpNum(st.lateralBlend, intent.isLateral ? 1.0 : 0.0, blendAlpha);

            // 步頻隨移動速度調整，避免停下或慢速時腿部空轉造成滑步感
            const speedNorm = clampNum(intent.speed / 4.2, 0.0, 1.4);
            let cadence = 3.6 + speedNorm * 4.8;
            if (intent.isBackward) {
                cadence *= IK_CONFIG.backwardCadenceMultiplier;
            } else if (intent.isLateral) {
                cadence *= IK_CONFIG.crabStepCadenceMultiplier;
            } else if (intent.isCrouching) {
                cadence *= 0.88;
            }

            if (intent.isMoving && st.moveBlend > 0.02) {
                st.gaitPhase += cadence * dt * (0.35 + 0.65 * st.moveBlend);
            }

            const leftGait = sampleLegGait(st.gaitPhase);
            const rightGait = sampleLegGait(st.gaitPhase + Math.PI);

            const crouchDrop = IK_CONFIG.crouchPelvisDrop * st.crouchBlend;
            const slideDrop = IK_CONFIG.slidePelvisDrop * st.slideBlend;

            const bobScale = (1.0 - (1.0 - IK_CONFIG.crouchBobScale) * st.crouchBlend) * st.moveBlend;
            const stepBounce = Math.abs(Math.sin(st.gaitPhase)) * IK_CONFIG.pelvisVerticalBobAmp * bobScale;
            const lateralShift = Math.sin(st.gaitPhase) * IK_CONFIG.pelvisLateralSwayAmp * st.moveBlend;

            const pelvisYaw = Math.sin(st.gaitPhase) * IK_CONFIG.pelvisYawSwayAmp * st.moveBlend;
            const pelvisRoll = -Math.cos(st.gaitPhase) * IK_CONFIG.pelvisRollSwayAmp * st.moveBlend;

            const spineStraighten = 1.0 - IK_CONFIG.crouchSpineStraightenFactor * st.crouchBlend;
            const forwardPitch = IK_CONFIG.forwardLeanPitch * st.forwardBlend * st.moveBlend * spineStraighten;
            const backwardPitch = IK_CONFIG.backwardLeanPitch * st.backwardBlend * st.moveBlend * (1.0 - 0.5 * st.crouchBlend);
            const crabYaw = intent.isLateral
                ? clampNum(intent.rightSpeed * 0.16, -0.22, 0.22) * st.lateralBlend
                : 0.0;

            if (soldier.bodyPivot) {
                const targetY = crouchDrop + slideDrop - stepBounce;
                const targetRotX = forwardPitch + backwardPitch + 0.30 * st.slideBlend + st.flinchPitch * 0.35;
                const targetRotY = pelvisYaw + crabYaw;
                const targetRotZ = pelvisRoll + st.flinchRoll * 0.35;

                soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, lateralShift, fastAlpha);
                soldier.bodyPivot.position.y = lerpNum(soldier.bodyPivot.position.y, targetY, fastAlpha);
                soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, 0.0, fastAlpha);

                soldier.bodyPivot.rotation.x = lerpNum(soldier.bodyPivot.rotation.x, targetRotX, blendAlpha);
                soldier.bodyPivot.rotation.y = lerpNum(soldier.bodyPivot.rotation.y, targetRotY, blendAlpha);
                soldier.bodyPivot.rotation.z = lerpNum(soldier.bodyPivot.rotation.z, targetRotZ, blendAlpha);
            }

            const strideScale = intent.isBackward
                ? IK_CONFIG.backwardStrideScale
                : (intent.isCrouching ? IK_CONFIG.crouchStrideScale : 1.0);
            const stepAmp = clampNum(0.12 + speedNorm * 0.24, 0.12, 0.38) * strideScale * st.moveBlend;
            const jointAlpha = dampFactor(15.0, dt);

            const applyLeg = (legPivot, gait, sideSign) => {
                if (!legPivot) return;
                const rig = resolveLegRig(THREE, legPivot);

                const baseThigh = lerpNum(IK_CONFIG.standingThighPitch, IK_CONFIG.crouchThighPitch, st.crouchBlend);
                const baseShin = lerpNum(IK_CONFIG.standingShinPitch, IK_CONFIG.crouchShinPitch, st.crouchBlend);
                const baseAnkle = lerpNum(IK_CONFIG.standingAnklePitch, IK_CONFIG.crouchAnklePitch, st.crouchBlend);

                let thighPitch = baseThigh;
                let shinPitch = baseShin;
                let anklePitch = baseAnkle;
                let rollZ = 0.0;

                if (intent.isLateral && st.lateralBlend > 0.05) {
                    // 橫向「拼步」：側跨與跟進併攏
                    const dir = intent.rightSpeed >= 0.0 ? 1.0 : -1.0;
                    const lead = gait.swingLift;
                    const follow = gait.footRoll + gait.toePushOff * 0.5;

                    if (dir > 0.0) {
                        rollZ = sideSign > 0.0
                            ? -IK_CONFIG.crabStepLateralAmp * lead * st.lateralBlend
                            : -IK_CONFIG.crabStepLateralAmp * 0.55 * follow * st.lateralBlend;
                    } else {
                        rollZ = sideSign < 0.0
                            ? IK_CONFIG.crabStepLateralAmp * lead * st.lateralBlend
                            : IK_CONFIG.crabStepLateralAmp * 0.55 * follow * st.lateralBlend;
                    }

                    thighPitch = baseThigh - gait.swingLift * 0.20 * st.lateralBlend;
                    shinPitch = baseShin + gait.swingLift * 0.34 * st.lateralBlend;
                    anklePitch = baseAnkle - gait.swingLift * 0.14 * st.lateralBlend;
                } else if (intent.isBackward && st.backwardBlend > 0.05) {
                    // 後退「交替向後探步」：較快頻率、較小步幅，先向後探步再承重
                    const lift = gait.isStance ? 0.0 : gait.swingLift * stepAmp * 0.78;
                    const probeBack = gait.isStance ? 0.0 : gait.probeSettle * 0.15 * st.backwardBlend;

                    thighPitch = baseThigh + lift - probeBack;
                    shinPitch = baseShin + (gait.isStance
                        ? gait.heelStrike * 0.20 * st.backwardBlend
                        : (0.26 + gait.swingLift * 0.38) * st.backwardBlend);
                    anklePitch = baseAnkle - gait.toePushOff * 0.16 * st.backwardBlend;
                } else {
                    // 前進「戰術貓步」：腳跟觸地 -> 腳掌滾動 -> 腳尖蹬離
                    const swingSigned = gait.isStance
                        ? lerpNum(0.28, -0.24, gait.stanceT) * stepAmp
                        : lerpNum(-0.24, 0.28, gait.swingT) * stepAmp;

                    thighPitch = baseThigh - swingSigned - (gait.isStance ? 0.0 : gait.swingLift * 0.14 * st.moveBlend);
                    shinPitch = baseShin + (gait.isStance
                        ? gait.heelStrike * 0.18 * st.moveBlend + gait.footRoll * 0.10 * st.moveBlend
                        : (0.22 + gait.swingLift * 0.42) * st.moveBlend);
                    anklePitch = baseAnkle
                        + gait.heelStrike * 0.12 * st.moveBlend
                        - gait.toePushOff * 0.20 * st.moveBlend;
                }

                legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, jointAlpha);
                legPivot.rotation.z = lerpNum(legPivot.rotation.z, rollZ, jointAlpha);

                if (rig.thighNode) {
                    rig.thighNode.rotation.x = lerpNum(rig.thighNode.rotation.x, thighPitch, jointAlpha);
                }
                if (rig.shinNode) {
                    rig.shinNode.rotation.x = lerpNum(rig.shinNode.rotation.x, shinPitch, jointAlpha);
                }
                if (rig.ankleNode) {
                    rig.ankleNode.rotation.x = lerpNum(rig.ankleNode.rotation.x, anklePitch, jointAlpha);
                }
            };

            applyLeg(soldier.leftLegPivot, leftGait, -1.0);
            applyLeg(soldier.rightLegPivot, rightGait, 1.0);
        }

        _updateUpperBodyAndArms(soldier, st, dt, ctx, intent) {
            const hasTarget = Boolean(ctx.hasTarget && ctx.aimTarget);
            const pos = soldier.position || (soldier.rootGroup && soldier.rootGroup.position) || null;
            const baseYaw = soldier.rootGroup && soldier.rootGroup.rotation && typeof soldier.rootGroup.rotation.y === 'number'
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

            let desiredTorsoYaw = 0.0;
            let desiredHeadYaw = 0.0;
            let desiredAimPitch = 0.0;

            if (hasTarget && pos) {
                const originX = pos.x;
                const originY = (typeof pos.y === 'number' ? pos.y : 0.0)
                    + lerpNum(IK_CONFIG.shoulderBaseY, IK_CONFIG.crouchShoulderBaseY, st.crouchBlend)
                    - IK_CONFIG.slidePelvisDrop * st.slideBlend;
                const originZ = pos.z;

                const dx = ctx.aimTarget.x - originX;
                const dy = ctx.aimTarget.y - originY;
                const dz = ctx.aimTarget.z - originZ;
                const horizDist = Math.max(0.05, Math.hypot(dx, dz));

                const worldYaw = Math.atan2(-dx, -dz);
                const relYaw = wrapAngle(worldYaw - baseYaw);

                desiredTorsoYaw = clampNum(relYaw * 0.65, -IK_CONFIG.maxTorsoYaw, IK_CONFIG.maxTorsoYaw);
                desiredHeadYaw = clampNum(relYaw - desiredTorsoYaw, -IK_CONFIG.maxHeadYaw, IK_CONFIG.maxHeadYaw);
                desiredAimPitch = clampNum(Math.atan2(dy, horizDist), IK_CONFIG.minAimPitch, IK_CONFIG.maxAimPitch);
            }

            const aimAlpha = dampFactor(IK_CONFIG.aimSmoothRate, dt);
            st.torsoYaw = lerpAngle(st.torsoYaw, desiredTorsoYaw, aimAlpha);
            st.headYaw = lerpAngle(st.headYaw, desiredHeadYaw, aimAlpha);
            st.aimPitch = lerpNum(st.aimPitch, desiredAimPitch, aimAlpha);
            st.torsoPitch = lerpNum(st.torsoPitch, desiredAimPitch * IK_CONFIG.torsoPitchRatio, aimAlpha);
            st.headPitch = lerpNum(st.headPitch, desiredAimPitch * IK_CONFIG.headPitchRatio, aimAlpha);

            const bodyYaw = soldier.bodyPivot && soldier.bodyPivot.rotation && typeof soldier.bodyPivot.rotation.y === 'number'
                ? soldier.bodyPivot.rotation.y
                : 0.0;
            const counterYaw = -bodyYaw * IK_CONFIG.crabTorsoCounterYawScale * IK_CONFIG.counterYawGain;
            const backArch = IK_CONFIG.backwardSpineArchPitch * st.backwardBlend * st.moveBlend;

            if (soldier.torsoMesh) {
                soldier.torsoMesh.rotation.y = clampNum(
                    st.torsoYaw + counterYaw + st.flinchYaw * 0.40,
                    -Math.PI * 0.6,
                    Math.PI * 0.6
                );
                soldier.torsoMesh.rotation.x = clampNum(
                    st.torsoPitch + backArch - st.flinchPitch * 0.35 - st.fireKick * 0.15,
                    -0.7,
                    0.7
                );
                soldier.torsoMesh.rotation.z = clampNum(st.flinchRoll * 0.35, -0.35, 0.35);
            }

            if (soldier.headGroup) {
                soldier.headGroup.rotation.y = clampNum(
                    st.torsoYaw + st.headYaw + st.flinchYaw * 0.25,
                    -Math.PI * 0.7,
                    Math.PI * 0.7
                );
                soldier.headGroup.rotation.x = clampNum(
                    st.headPitch - st.flinchPitch * 0.40,
                    -0.8,
                    0.8
                );
                soldier.headGroup.rotation.z = clampNum(st.flinchRoll * 0.40, -0.35, 0.35);
            }

            if (soldier.weaponHoldGroup) {
                const holdAlpha = dampFactor(20.0, dt);
                const pitchLift = -st.aimPitch;
                soldier.weaponHoldGroup.position.y = lerpNum(
                    soldier.weaponHoldGroup.position.y,
                    1.345 + Math.sin(pitchLift) * 0.09 + st.fireKick * 0.035,
                    holdAlpha
                );
                soldier.weaponHoldGroup.rotation.x = lerpNum(
                    soldier.weaponHoldGroup.rotation.x,
                    pitchLift - st.fireKick * 0.36 + st.forearmOffsetPitch * 0.25,
                    holdAlpha
                );
                soldier.weaponHoldGroup.rotation.y = lerpNum(
                    soldier.weaponHoldGroup.rotation.y,
                    -0.05 + st.torsoYaw * 0.20 + st.forearmOffsetYaw * 0.22,
                    holdAlpha
                );
            }

            const bobScale = (1.0 - (1.0 - IK_CONFIG.crouchBobScale) * st.crouchBlend) * st.moveBlend;
            const shoulderBob = Math.sin(st.gaitPhase * 2.0) * IK_CONFIG.upperBobAmp * bobScale;
            const armAlpha = dampFactor(16.0, dt);

            const applyArm = (armPivot, sideSign) => {
                if (!armPivot) return;
                if (!armPivot.userData._basePos) {
                    armPivot.userData._basePos = {
                        x: armPivot.position.x,
                        y: armPivot.position.y,
                        z: armPivot.position.z
                    };
                }
                const bp = armPivot.userData._basePos;
                armPivot.position.x = lerpNum(armPivot.position.x, bp.x - sideSign * 0.025 * st.crouchBlend, armAlpha);
                armPivot.position.y = lerpNum(armPivot.position.y, bp.y + shoulderBob, armAlpha);
                armPivot.position.z = bp.z;

                const rig = resolveArmRig(armPivot);
                const rollTarget = sideSign * lerpNum(
                    IK_CONFIG.upperArmRollOut,
                    IK_CONFIG.crouchUpperArmRollOut,
                    st.crouchBlend
                );

                if (rig.upperJoint) {
                    const uTargetX = rig.baseUpperRot.x - st.aimPitch * IK_CONFIG.upperArmPitchScale - st.fireKick * 0.16;
                    const uTargetY = rig.baseUpperRot.y + st.torsoYaw * IK_CONFIG.upperArmYawScale;
                    const uTargetZ = rig.baseUpperRot.z + rollTarget;

                    rig.upperJoint.rotation.x = lerpNum(rig.upperJoint.rotation.x, uTargetX, armAlpha);
                    rig.upperJoint.rotation.y = lerpNum(rig.upperJoint.rotation.y, uTargetY, armAlpha);
                    rig.upperJoint.rotation.z = lerpNum(rig.upperJoint.rotation.z, uTargetZ, armAlpha);
                }

                if (rig.foreJoint) {
                    const fTargetX = rig.baseForeRot.x
                        - st.aimPitch * IK_CONFIG.forearmPitchScale
                        - st.fireKick * 0.24
                        + st.forearmOffsetPitch;
                    const fTargetY = rig.baseForeRot.y + st.forearmOffsetYaw * 0.65;

                    rig.foreJoint.rotation.x = lerpNum(rig.foreJoint.rotation.x, fTargetX, armAlpha);
                    rig.foreJoint.rotation.y = lerpNum(rig.foreJoint.rotation.y, fTargetY, armAlpha);
                }

                if (rig.handJoint) {
                    const hTargetX = rig.baseHandRot.x - st.forearmOffsetPitch * IK_CONFIG.wristStabilizeGain;
                    const hTargetY = rig.baseHandRot.y - st.forearmOffsetYaw * IK_CONFIG.wristStabilizeGain;
                    rig.handJoint.rotation.x = lerpNum(rig.handJoint.rotation.x, hTargetX, armAlpha);
                    rig.handJoint.rotation.y = lerpNum(rig.handJoint.rotation.y, hTargetY, armAlpha);
                }
            };

            applyArm(soldier.rightArmPivot, 1.0);
            applyArm(soldier.leftArmPivot, -1.0);
        }

        updateSoldier(soldier, deltaTime, ikCtx) {
            const THREE = global.THREE;
            if (!THREE || !soldier || !soldier.alive || !soldier.rootGroup) return;

            const dt = clampNum(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const ctx = ikCtx || {};
            const st = this._getState(soldier.id);

            const intent = this._analyzeIntent(soldier, ctx);
            this._updateDynamics(st, dt, intent);
            this._updatePelvisAndLegs(THREE, soldier, st, dt, intent);
            this._updateUpperBodyAndArms(soldier, st, dt, ctx, intent);
        }

        updateBatch(deltaTime, contextsByIdOrList) {
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') return;
            const soldiers = this.soldierManager.getAllSoldiers();
            if (!Array.isArray(soldiers)) return;

            const isMap = contextsByIdOrList && typeof contextsByIdOrList.get === 'function';
            const isArray = Array.isArray(contextsByIdOrList);

            for (let i = 0; i < soldiers.length; i++) {
                const s = soldiers[i];
                if (!s || !s.alive) continue;

                let ctx = null;
                if (isMap) {
                    ctx = contextsByIdOrList.get(s.id) || null;
                } else if (isArray) {
                    ctx = contextsByIdOrList.find((item) => item && (item.id === s.id || item.soldierId === s.id)) || null;
                }
                this.updateSoldier(s, deltaTime, ctx);
            }
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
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
        UPPER_LOWER_IK_CONFIG: IK_CONFIG
    };

    TacticalWarfare.EnemyUpperLowerIK = instance;
    TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);

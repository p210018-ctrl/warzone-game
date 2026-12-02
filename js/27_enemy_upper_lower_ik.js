/**
 * ============================================================================
 * 27_enemy_upper_lower_ik.js
 * 敵軍全身關節獨立解耦與戰術步態動作系統（完整版，無省略）
 *
 * 包含內容：
 * 1. 肩膀、上臂、前臂（下臂）、手掌/手腕獨立關節解耦與手掌位置後移修正
 * 2. 急停/變向時前臂比上臂慢半拍的細微慣性回彈與阻尼
 * 3. 大腿、小腿、腳踝三段屈伸緩衝與「腳跟觸地 -> 腳掌滾動 -> 腳尖蹬離」
 * 4. 骨盆自然左右擺動與垂直緩衝，消除滑步感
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
        // 瞄準與胸腔/腰部反向扭轉參數
        maxTorsoYaw: 0.92,
        maxHeadYaw: 0.62,
        minAimPitch: -0.78,
        maxAimPitch: 0.78,
        torsoPitchRatio: 0.20,
        headPitchRatio: 0.72,
        aimSmoothRate: 16.0,
        counterYawGain: 0.94,

        // 手掌後移修正（向後挪動與內收，避免往前探出或懸空）
        palmBackOffsetZ: 0.085,
        palmInwardOffsetX: 0.035,
        palmVerticalOffsetY: -0.015,

        // 上臂 / 前臂 / 手腕 獨立關節參數
        shoulderBaseY: 1.38,
        crouchShoulderBaseY: 1.04,
        upperArmNeutralPitch: -0.58,
        upperArmRollOut: 0.14,
        crouchUpperArmRollOut: 0.04,
        forearmNeutralFlex: -0.92,
        wristStabilizeGain: 0.55,
        upperBobAmp: 0.024,
        crouchBobScale: 0.36,
        forearmInertiaLagRate: 8.5,
        forearmReboundGain: 0.19,
        forearmReboundDecay: 11.0,

        // 骨盆與低重心「坐低身姿」參數
        crouchPelvisDrop: -0.36,
        slidePelvisDrop: -0.24,
        pelvisVerticalBobAmp: 0.032,
        pelvisLateralSwayAmp: 0.024,
        pelvisYawSwayAmp: 0.085,
        pelvisRollSwayAmp: 0.065,

        // 前進「戰術貓步」與後退「交替向後探步」參數
        forwardLeanPitch: 0.16,
        crouchSpineStraightenFactor: 0.78,
        backwardLeanPitch: -0.11,
        backwardSpineArchPitch: -0.08,
        backwardCadenceMultiplier: 1.32,
        backwardStrideScale: 0.64,
        crouchStrideScale: 0.62,

        // 橫向「拼步」（螃蟹步）參數
        crabStepLateralAmp: 0.34,
        crabStepCadenceMultiplier: 1.18,
        crabTorsoCounterYawScale: 0.92,

        // 大腿 / 小腿 / 腳踝 關節角度參數
        thighKneeJointOffsetY: -0.42,
        shinAnkleJointOffsetY: -0.40,
        standingThighFlex: -0.12,
        standingShinFlex: 0.20,
        standingAnkleFlex: -0.08,
        crouchThighFlex: -1.18,
        crouchShinFlex: 1.42,
        crouchAnkleFlex: -0.24,

        // 開火後座與受擊硬直參數
        fireKickPitchImpulse: 0.18,
        fireKickDecay: 24.0,
        flinchDecay: 18.0,
        flinchPitchMax: 0.24,
        flinchYawMax: 0.18,
        flinchRollMax: 0.15
    });

    function clampValue(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) {
            return minVal;
        }
        if (val < minVal) {
            return minVal;
        }
        if (val > maxVal) {
            return maxVal;
        }
        return val;
    }

    function lerpValue(a, b, t) {
        return a + (b - a) * t;
    }

    function dampAlpha(rate, dt) {
        const safeRate = Math.max(0.001, rate);
        const safeDt = clampValue(dt, 0.0001, 0.1);
        return 1.0 - Math.exp(-safeRate * safeDt);
    }

    function wrapAngleRad(angle) {
        let wrapped = angle;
        while (wrapped > Math.PI) {
            wrapped -= Math.PI * 2.0;
        }
        while (wrapped < -Math.PI) {
            wrapped += Math.PI * 2.0;
        }
        return wrapped;
    }

    function lerpAngleRad(current, target, alpha) {
        const diff = wrapAngleRad(target - current);
        return wrapAngleRad(current + diff * alpha);
    }

    function smoothStep01(edge0, edge1, x) {
        const span = edge1 - edge0;
        if (Math.abs(span) < 1e-6) {
            return x >= edge1 ? 1.0 : 0.0;
        }
        const t = clampValue((x - edge0) / span, 0.0, 1.0);
        return t * t * (3.0 - 2.0 * t);
    }

    function triangleWave01(phase) {
        const norm = (((phase / (Math.PI * 2.0)) % 1.0) + 1.0) % 1.0;
        return norm < 0.5 ? norm * 2.0 : (1.0 - norm) * 2.0;
    }

    /**
     * 遞迴尋找符合關鍵字的子節點，用於精準辨識上臂、前臂、手腕與手掌
     */
    function findDescendantByKeywords(root, keywords, excludeKeywords) {
        if (!root || !Array.isArray(root.children)) {
            return null;
        }
        const inc = Array.isArray(keywords) ? keywords : [];
        const exc = Array.isArray(excludeKeywords) ? excludeKeywords : [];

        for (let i = 0; i < root.children.length; i = i + 1) {
            const child = root.children[i];
            if (!child) continue;
            if (child.userData && child.userData.isIkProtected) {
                continue;
            }
            const lowerName = String(child.name || '').toLowerCase();
            let excluded = false;
            for (let e = 0; e < exc.length; e = e + 1) {
                if (lowerName.indexOf(exc[e]) !== -1) {
                    excluded = true;
                    break;
                }
            }
            if (!excluded) {
                for (let k = 0; k < inc.length; k = k + 1) {
                    if (lowerName.indexOf(inc[k]) !== -1) {
                        return child;
                    }
                }
            }
            const nested = findDescendantByKeywords(child, inc, exc);
            if (nested) {
                return nested;
            }
        }
        return null;
    }

    /**
     * 解析手臂結構：上臂（upperArm）、前臂/下臂（foreArm）、手掌/手腕（handPalm）
     * 並將手掌局部位置向後挪動（palmBackOffsetZ）與內收，避免前探或脫節
     */
    function resolveAndPrepareArmChain(THREE, armPivot, sideSign) {
        if (!armPivot) {
            return {
                upperArm: null,
                foreArm: null,
                handPalm: null
            };
        }

        if (!armPivot.userData) {
            armPivot.userData = {};
        }

        if (armPivot.userData._armRigPrepared) {
            return {
                upperArm: armPivot.userData._upperArm || armPivot,
                foreArm: armPivot.userData._foreArm || null,
                handPalm: armPivot.userData._handPalm || null
            };
        }

        let upperArm = armPivot.upperArm || findDescendantByKeywords(
            armPivot,
            ['upperarm', 'upper_arm', 'upper', 'bicep', 'humerus', 'shoulder'],
            ['fore', 'lower', 'hand', 'palm', 'glove', 'wrist']
        );

        if (!upperArm && Array.isArray(armPivot.children) && armPivot.children.length > 0) {
            for (let i = 0; i < armPivot.children.length; i = i + 1) {
                const ch = armPivot.children[i];
                if (!ch) continue;
                const n = String(ch.name || '').toLowerCase();
                if (n.indexOf('hand') === -1 && n.indexOf('palm') === -1 && n.indexOf('glove') === -1) {
                    upperArm = ch;
                    break;
                }
            }
        }
        if (!upperArm) {
            upperArm = armPivot;
        }

        let foreArm = armPivot.foreArm || armPivot.lowerArm || findDescendantByKeywords(
            armPivot,
            ['forearm', 'fore_arm', 'lowerarm', 'lower_arm', 'fore', 'lower', 'elbow', 'radius', 'ulna'],
            ['upper', 'hand', 'palm', 'glove']
        );

        // 若模型沒有獨立前臂子節點，且上臂下有獨立子群組，則建立或綁定前臂關節
        if (!foreArm && upperArm !== armPivot && Array.isArray(upperArm.children)) {
            for (let j = 0; j < upperArm.children.length; j = j + 1) {
                const sub = upperArm.children[j];
                if (!sub) continue;
                const sn = String(sub.name || '').toLowerCase();
                if (sn.indexOf('hand') === -1 && sn.indexOf('palm') === -1 && sn.indexOf('glove') === -1) {
                    foreArm = sub;
                    break;
                }
            }
        }

        if (!foreArm && THREE) {
            const elbowGroup = new THREE.Group();
            elbowGroup.name = (armPivot.name || 'Arm') + '_ForeArmPivot';
            elbowGroup.position.set(0, -0.28, 0);

            const toMove = [];
            const searchRoot = upperArm !== armPivot ? upperArm : armPivot;
            if (Array.isArray(searchRoot.children)) {
                for (let k = 0; k < searchRoot.children.length; k = k + 1) {
                    const c = searchRoot.children[k];
                    if (!c || c === elbowGroup) continue;
                    const cn = String(c.name || '').toLowerCase();
                    if (cn.indexOf('fore') !== -1 || cn.indexOf('lower') !== -1 || cn.indexOf('hand') !== -1 || cn.indexOf('palm') !== -1 || cn.indexOf('glove') !== -1) {
                        toMove.push(c);
                    }
                }
            }

            for (let m = 0; m < toMove.length; m = m + 1) {
                const item = toMove[m];
                if (item.parent) {
                    item.parent.remove(item);
                }
                if (item.position) {
                    item.position.y = item.position.y + 0.28;
                }
                elbowGroup.add(item);
            }

            if (elbowGroup.children.length > 0) {
                if (upperArm !== armPivot) {
                    upperArm.add(elbowGroup);
                } else {
                    armPivot.add(elbowGroup);
                }
                foreArm = elbowGroup;
            }
        }

        const handPalm = armPivot.handMesh || armPivot.palmMesh || findDescendantByKeywords(
            armPivot,
            ['hand', 'palm', 'glove', 'wrist', 'finger'],
            ['upper', 'fore', 'lower', 'elbow', 'shoulder']
        );

        // 將手掌位置向後挪動並內收，修正前探與外飄
        if (handPalm && handPalm.position) {
            if (!handPalm.userData._origPalmPos) {
                handPalm.userData._origPalmPos = {
                    x: handPalm.position.x,
                    y: handPalm.position.y,
                    z: handPalm.position.z
                };
            }
            const origP = handPalm.userData._origPalmPos;
            handPalm.position.x = origP.x - sideSign * IK_CONFIG.palmInwardOffsetX;
            handPalm.position.y = origP.y + IK_CONFIG.palmVerticalOffsetY;
            handPalm.position.z = origP.z + IK_CONFIG.palmBackOffsetZ;
        }

        armPivot.userData._armRigPrepared = true;
        armPivot.userData._upperArm = upperArm;
        armPivot.userData._foreArm = foreArm;
        armPivot.userData._handPalm = handPalm;

        return {
            upperArm: upperArm,
            foreArm: foreArm,
            handPalm: handPalm
        };
    }

    /**
     * 確保腿部具備獨立的三段關節階層：
     * 大腿（thighPivot） -> 小腿（shinPivot） -> 腳踝/腳掌（anklePivot）
     * 讓大腿、小腿與腳踝分開做屈伸與滾動，杜絕整條腿像棍子一起甩動
     */
    function resolveAndPrepareLegChain(THREE, legPivot, sideSign) {
        if (!legPivot) {
            return {
                thighPivot: null,
                shinPivot: null,
                anklePivot: null
            };
        }

        if (!legPivot.userData) {
            legPivot.userData = {};
        }

        if (legPivot.userData._legRigPrepared) {
            return {
                thighPivot: legPivot.userData._thighPivot || legPivot,
                shinPivot: legPivot.userData._shinPivot || null,
                anklePivot: legPivot.userData._anklePivot || null
            };
        }

        if (!THREE) {
            return {
                thighPivot: legPivot,
                shinPivot: null,
                anklePivot: null
            };
        }

        const existingThigh = findDescendantByKeywords(
            legPivot,
            ['thigh', 'upperleg', 'upper_leg'],
            ['shin', 'calf', 'lowerleg', 'lower_leg', 'foot', 'ankle', 'boot']
        );
        const existingShin = findDescendantByKeywords(
            legPivot,
            ['shin', 'calf', 'lowerleg', 'lower_leg', 'knee'],
            ['thigh', 'upperleg', 'foot', 'ankle', 'boot', 'toe']
        );
        const existingAnkle = findDescendantByKeywords(
            legPivot,
            ['ankle', 'foot', 'boot', 'toe'],
            ['thigh', 'shin', 'calf', 'knee']
        );

        const thighPivot = existingThigh || new THREE.Group();
        if (!existingThigh) {
            thighPivot.name = (legPivot.name || 'Leg') + '_ThighPivot';
        }

        const shinPivot = existingShin || new THREE.Group();
        if (!existingShin) {
            shinPivot.name = (legPivot.name || 'Leg') + '_ShinPivot';
            shinPivot.position.set(0, IK_CONFIG.thighKneeJointOffsetY, 0);
        }

        const anklePivot = existingAnkle || new THREE.Group();
        if (!existingAnkle) {
            anklePivot.name = (legPivot.name || 'Leg') + '_AnklePivot';
            anklePivot.position.set(0, IK_CONFIG.shinAnkleJointOffsetY, 0);
        }

        if (!existingThigh || !existingShin || !existingAnkle) {
            const rawChildren = Array.isArray(legPivot.children) ? legPivot.children.slice() : [];
            for (let i = 0; i < rawChildren.length; i = i + 1) {
                const ch = rawChildren[i];
                if (!ch || ch === thighPivot || ch === shinPivot || ch === anklePivot) {
                    continue;
                }

                let minY = 0;
                if (ch.geometry && ch.geometry.boundingBox) {
                    minY = ch.geometry.boundingBox.min.y + (ch.position ? ch.position.y : 0);
                } else if (ch.position && typeof ch.position.y === 'number') {
                    minY = ch.position.y;
                }

                legPivot.remove(ch);

                if (minY < -0.74) {
                    if (ch.position) {
                        ch.position.y = ch.position.y - IK_CONFIG.thighKneeJointOffsetY - IK_CONFIG.shinAnkleJointOffsetY;
                    }
                    anklePivot.add(ch);
                } else if (minY < -0.38) {
                    if (ch.position) {
                        ch.position.y = ch.position.y - IK_CONFIG.thighKneeJointOffsetY;
                    }
                    shinPivot.add(ch);
                } else {
                    thighPivot.add(ch);
                }
            }

            if (!existingAnkle) {
                shinPivot.add(anklePivot);
            }
            if (!existingShin) {
                thighPivot.add(shinPivot);
            }
            if (!existingThigh) {
                legPivot.add(thighPivot);
            }
        }

        legPivot.userData._legRigPrepared = true;
        legPivot.userData._thighPivot = thighPivot;
        legPivot.userData._shinPivot = shinPivot;
        legPivot.userData._anklePivot = anklePivot;
        legPivot.userData._sideSign = sideSign;

        return {
            thighPivot: thighPivot,
            shinPivot: shinPivot,
            anklePivot: anklePivot
        };
    }

    /**
     * 計算單一腿部在給定相位下的力學階段：
     * 0.0 ~ 0.5：支撐相（腳跟觸地 -> 腳掌滾動 -> 腳尖蹬離）
     * 0.5 ~ 1.0：擺動相（離地抬腿 -> 前擺/後探 -> 準備落地）
     */
    function evaluateLegGaitPhase(phaseRad, isBackward, isLateral) {
        const wrapped = (((phaseRad / (Math.PI * 2.0)) % 1.0) + 1.0) % 1.0;
        const stancePhase = wrapped < 0.5 ? wrapped * 2.0 : 1.0;
        const swingPhase = wrapped >= 0.5 ? (wrapped - 0.5) * 2.0 : 0.0;
        const isStance = wrapped < 0.5;

        // 支撐相力學：0.0~0.25 腳跟觸地吸震，0.25~0.75 腳掌滾動承重，0.75~1.0 腳尖蹬離發力
        const heelStrikeWeight = 1.0 - smoothStep01(0.0, 0.28, stancePhase);
        const footRollWeight = smoothStep01(0.18, 0.52, stancePhase) * (1.0 - smoothStep01(0.68, 0.95, stancePhase));
        const toePushOffWeight = smoothStep01(0.65, 1.0, stancePhase);

        // 擺動相弧線：中間最高，起落平順
        const swingArc = Math.sin(swingPhase * Math.PI);
        const probeTouchdown = smoothStep01(0.62, 0.96, swingPhase);

        return {
            wrapped: wrapped,
            isStance: isStance,
            stancePhase: stancePhase,
            swingPhase: swingPhase,
            swingArc: swingArc,
            heelStrikeWeight: heelStrikeWeight,
            footRollWeight: footRollWeight,
            toePushOffWeight: toePushOffWeight,
            probeTouchdown: probeTouchdown,
            isBackward: Boolean(isBackward),
            isLateral: Boolean(isLateral)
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
            if (!EventBus || !Events) {
                return;
            }

            if (Events.ENEMY_HIT) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        const soldierId = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!soldierId) return;
                        const damage = payload && typeof payload.damage === 'number' ? payload.damage : 25;
                        const intensity = clampValue(damage / 50.0, 0.2, 1.25);
                        const dirX = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
                            ? clampValue(payload.hitDir.x, -1.0, 1.0)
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

        _getOrCreateState(soldierId) {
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

                    // 前臂相對上臂慢半拍的慣性回彈狀態
                    forearmReboundPitch: 0.0,
                    forearmReboundYaw: 0.0,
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
            const st = this._getOrCreateState(soldierId);
            st.fireKick = clampValue(st.fireKick + IK_CONFIG.fireKickPitchImpulse, 0.0, 0.42);
            st.forearmVelPitch = clampValue(st.forearmVelPitch + 1.8, -4.0, 4.0);
        }

        triggerHitFlinch(soldierId, intensity, dirSign) {
            if (!soldierId) return;
            const st = this._getOrCreateState(soldierId);
            const mag = clampValue(typeof intensity === 'number' ? intensity : 0.65, 0.15, 1.25);
            const side = typeof dirSign === 'number' ? clampValue(dirSign, -1.0, 1.0) : 0.0;

            st.flinchPitch = clampValue(
                st.flinchPitch + IK_CONFIG.flinchPitchMax * mag,
                -IK_CONFIG.flinchPitchMax,
                IK_CONFIG.flinchPitchMax
            );
            st.flinchYaw = clampValue(
                st.flinchYaw + side * IK_CONFIG.flinchYawMax * mag,
                -IK_CONFIG.flinchYawMax,
                IK_CONFIG.flinchYawMax
            );
            st.flinchRoll = clampValue(
                st.flinchRoll - side * IK_CONFIG.flinchRollMax * mag,
                -IK_CONFIG.flinchRollMax,
                IK_CONFIG.flinchRollMax
            );
        }

        _analyzeMovementIntent(soldier, ctx) {
            const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
            const vx = vel && typeof vel.x === 'number' ? vel.x : 0.0;
            const vz = vel && typeof vel.z === 'number' ? vel.z : 0.0;
            const horizSpeed = Math.hypot(vx, vz);

            const explicitSpeed = typeof ctx.moveSpeed === 'number' && !Number.isNaN(ctx.moveSpeed)
                ? Math.max(0.0, ctx.moveSpeed)
                : 0.0;
            const speed = Math.max(horizSpeed, explicitSpeed);

            const isCrouching = Boolean(ctx.isCrouching || soldier.isCrouching);
            const isSliding = Boolean(ctx.isSliding || soldier.isSliding);

            const yaw = soldier.rootGroup && soldier.rootGroup.rotation && typeof soldier.rootGroup.rotation.y === 'number'
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

            let forwardSpeed = 0.0;
            let rightSpeed = 0.0;

            if (horizSpeed > 0.08) {
                // 世界座標下角色朝向 (-sin(yaw), -cos(yaw)) 與右側向量 (cos(yaw), -sin(yaw))
                const fwdX = -Math.sin(yaw);
                const fwdZ = -Math.cos(yaw);
                const rightX = Math.cos(yaw);
                const rightZ = -Math.sin(yaw);

                forwardSpeed = vx * fwdX + vz * fwdZ;
                rightSpeed = vx * rightX + vz * rightZ;
            } else if (speed > 0.08) {
                forwardSpeed = speed;
                rightSpeed = 0.0;
            }

            const absFwd = Math.abs(forwardSpeed);
            const absRight = Math.abs(rightSpeed);

            // 判斷橫向拼步（螃蟹步）、後退探步、前進戰術貓步
            const isMoving = speed > 0.10 || isSliding;
            const isLateral = isMoving && absRight > Math.max(0.18, absFwd * 0.65);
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

        _updateInertialDynamics(st, dt, intent) {
            const safeDt = Math.max(0.006, dt);

            // 衰减開火後座與受擊硬直
            st.fireKick *= Math.exp(-IK_CONFIG.fireKickDecay * safeDt);
            const flinchDecayFactor = Math.exp(-IK_CONFIG.flinchDecay * safeDt);
            st.flinchPitch *= flinchDecayFactor;
            st.flinchYaw *= flinchDecayFactor;
            st.flinchRoll *= flinchDecayFactor;

            // 計算水平加速度（急停或變向時加速度會反轉或驟降）
            const rawAx = (intent.vx - st.prevVx) / safeDt;
            const rawAz = (intent.vz - st.prevVz) / safeDt;
            st.prevVx = intent.vx;
            st.prevVz = intent.vz;

            const accelAlpha = dampAlpha(18.0, safeDt);
            st.accelX = lerpValue(st.accelX, rawAx, accelAlpha);
            st.accelZ = lerpValue(st.accelZ, rawAz, accelAlpha);

            // 前臂比上臂慢半拍產生細微慣性回彈（二階彈簧阻尼）
            const targetReboundPitch = clampValue(
                -st.accelZ * 0.022 + st.fireKick * IK_CONFIG.forearmReboundGain,
                -0.24,
                0.24
            );
            const targetReboundYaw = clampValue(
                -st.accelX * 0.020,
                -0.22,
                0.22
            );

            const stiffness = 68.0;
            const damping = 13.5;

            const forcePitch = (targetReboundPitch - st.forearmReboundPitch) * stiffness - st.forearmVelPitch * damping;
            const forceYaw = (targetReboundYaw - st.forearmReboundYaw) * stiffness - st.forearmVelYaw * damping;

            st.forearmVelPitch = clampValue(st.forearmVelPitch + forcePitch * safeDt, -6.0, 6.0);
            st.forearmVelYaw = clampValue(st.forearmVelYaw + forceYaw * safeDt, -6.0, 6.0);

            const lagAlpha = dampAlpha(IK_CONFIG.forearmInertiaLagRate, safeDt);
            st.forearmReboundPitch = clampValue(
                lerpValue(st.forearmReboundPitch + st.forearmVelPitch * safeDt, targetReboundPitch, lagAlpha * 0.45),
                -0.28,
                0.28
            );
            st.forearmReboundYaw = clampValue(
                lerpValue(st.forearmReboundYaw + st.forearmVelYaw * safeDt, targetReboundYaw, lagAlpha * 0.45),
                -0.25,
                0.25
            );
        }

        _updatePelvisAndLegs(THREE, soldier, st, dt, intent) {
            const blendRate = dampAlpha(13.0, dt);
            const fastBlendRate = dampAlpha(16.0, dt);

            st.moveBlend = lerpValue(st.moveBlend, intent.isMoving ? 1.0 : 0.0, blendRate);
            st.crouchBlend = lerpValue(st.crouchBlend, intent.isCrouching ? 1.0 : 0.0, blendRate);
            st.slideBlend = lerpValue(st.slideBlend, intent.isSliding ? 1.0 : 0.0, fastBlendRate);
            st.forwardBlend = lerpValue(st.forwardBlend, intent.isForward ? 1.0 : 0.0, blendRate);
            st.backwardBlend = lerpValue(st.backwardBlend, intent.isBackward ? 1.0 : 0.0, blendRate);
            st.lateralBlend = lerpValue(st.lateralBlend, intent.isLateral ? 1.0 : 0.0, blendRate);

            // 步頻計算：後退探步較快、橫向拼步較緊湊、坐低蹲行略穩
            let cadence = 5.6 + clampValue(intent.speed * 1.15, 0.0, 4.2);
            if (intent.isBackward) {
                cadence *= IK_CONFIG.backwardCadenceMultiplier;
            } else if (intent.isLateral) {
                cadence *= IK_CONFIG.crabStepCadenceMultiplier;
            } else if (intent.isCrouching) {
                cadence *= 0.88;
            }

            if (intent.isMoving) {
                st.gaitPhase += cadence * dt;
            }

            const leftPhase = st.gaitPhase;
            const rightPhase = st.gaitPhase + Math.PI;

            const leftGait = evaluateLegGaitPhase(leftPhase, intent.isBackward, intent.isLateral);
            const rightGait = evaluateLegGaitPhase(rightPhase, intent.isBackward, intent.isLateral);

            // 骨盆高度與姿態：
            // 坐低身姿大幅下沉（宛如半坐空氣椅），但脊椎保持挺直（forwardLeanPitch 隨 crouchBlend 收斂）
            const crouchDrop = IK_CONFIG.crouchPelvisDrop * st.crouchBlend;
            const slideDrop = IK_CONFIG.slidePelvisDrop * st.slideBlend;

            const bobScale = (1.0 - (1.0 - IK_CONFIG.crouchBobScale) * st.crouchBlend) * st.moveBlend;
            const stepBounce = Math.abs(Math.sin(st.gaitPhase)) * IK_CONFIG.pelvisVerticalBobAmp * bobScale;
            const pelvisLateralOffset = Math.sin(st.gaitPhase) * IK_CONFIG.pelvisLateralSwayAmp * st.moveBlend;

            const pelvisYawSway = Math.sin(st.gaitPhase) * IK_CONFIG.pelvisYawSwayAmp * st.moveBlend;
            const pelvisRollSway = -Math.cos(st.gaitPhase) * IK_CONFIG.pelvisRollSwayAmp * st.moveBlend;

            // 前進侵略性前傾 vs 後退重心壓後、背微拱
            const spineStraighten = 1.0 - IK_CONFIG.crouchSpineStraightenFactor * st.crouchBlend;
            const forwardPitch = IK_CONFIG.forwardLeanPitch * st.forwardBlend * st.moveBlend * spineStraighten;
            const backwardPitch = IK_CONFIG.backwardLeanPitch * st.backwardBlend * st.moveBlend * (1.0 - 0.5 * st.crouchBlend);
            const crabSideYaw = intent.isLateral
                ? clampValue(intent.rightSpeed * 0.18, -0.26, 0.26) * st.lateralBlend
                : 0.0;

            if (soldier.bodyPivot) {
                const targetBodyY = crouchDrop + slideDrop - stepBounce;
                const targetBodyX = forwardPitch + backwardPitch + 0.34 * st.slideBlend + st.flinchPitch * 0.35;
                const targetBodyYRot = pelvisYawSway + crabSideYaw;
                const targetBodyZRot = pelvisRollSway + st.flinchRoll * 0.35;

                soldier.bodyPivot.position.x = lerpValue(soldier.bodyPivot.position.x, pelvisLateralOffset, fastBlendRate);
                soldier.bodyPivot.position.y = lerpValue(soldier.bodyPivot.position.y, targetBodyY, fastBlendRate);
                soldier.bodyPivot.position.z = lerpValue(soldier.bodyPivot.position.z, 0.0, fastBlendRate);

                soldier.bodyPivot.rotation.x = lerpValue(soldier.bodyPivot.rotation.x, targetBodyX, blendRate);
                soldier.bodyPivot.rotation.y = lerpValue(soldier.bodyPivot.rotation.y, targetBodyYRot, blendRate);
                soldier.bodyPivot.rotation.z = lerpValue(soldier.bodyPivot.rotation.z, targetBodyZRot, blendRate);
            }

            // 雙腿各自驅動「大腿」、「小腿」、「腳踝」三段關節
            const strideFactor = intent.isBackward
                ? IK_CONFIG.backwardStrideScale
                : (intent.isCrouching ? IK_CONFIG.crouchStrideScale : 1.0);
            const moveAmp = clampValue(intent.speed * 0.15, 0.14, 0.48) * strideFactor * st.moveBlend;

            const applySingleLeg = (legPivot, gaitInfo, sideSign) => {
                if (!legPivot) return;

                const chain = resolveAndPrepareLegChain(THREE, legPivot, sideSign);

                const baseThigh = lerpValue(IK_CONFIG.standingThighFlex, IK_CONFIG.crouchThighFlex, st.crouchBlend);
                const baseShin = lerpValue(IK_CONFIG.standingShinFlex, IK_CONFIG.crouchShinFlex, st.crouchBlend);
                const baseAnkle = lerpValue(IK_CONFIG.standingAnkleFlex, IK_CONFIG.crouchAnkleFlex, st.crouchBlend);

                let thighPitch = baseThigh;
                let shinPitch = baseShin;
                let anklePitch = baseAnkle;
                let hipRollZ = 0.0;

                if (intent.isLateral && st.lateralBlend > 0.05) {
                    // 橫向拼步（螃蟹步）：側跨發力與跟進併攏，雙膝保持深蹲彈性
                    const rightDir = intent.rightSpeed >= 0.0 ? 1.0 : -1.0;
                    const leadFactor = gaitInfo.swingArc;
                    const closeFactor = gaitInfo.footRollWeight + gaitInfo.toePushOffWeight * 0.5;

                    if (rightDir > 0.0) {
                        hipRollZ = sideSign > 0.0
                            ? -IK_CONFIG.crabStepLateralAmp * leadFactor * st.lateralBlend
                            : -IK_CONFIG.crabStepLateralAmp * 0.55 * closeFactor * st.lateralBlend;
                    } else {
                        hipRollZ = sideSign < 0.0
                            ? IK_CONFIG.crabStepLateralAmp * leadFactor * st.lateralBlend
                            : IK_CONFIG.crabStepLateralAmp * 0.55 * closeFactor * st.lateralBlend;
                    }

                    thighPitch = baseThigh - gaitInfo.swingArc * 0.26 * st.lateralBlend;
                    shinPitch = baseShin + gaitInfo.swingArc * 0.42 * st.lateralBlend;
                    anklePitch = baseAnkle - gaitInfo.swingArc * 0.16 * st.lateralBlend;
                } else if (intent.isBackward && st.backwardBlend > 0.05) {
                    // 後退「交替向後探步」：較快頻率、較小步幅，小腿先向後探出輕觸地面再承重
                    const probeLift = gaitInfo.isStance ? 0.0 : gaitInfo.swingArc * moveAmp * 0.85;
                    const probeReachBack = gaitInfo.isStance ? 0.0 : gaitInfo.probeTouchdown * 0.18 * st.backwardBlend;

                    thighPitch = baseThigh + probeLift - probeReachBack;
                    shinPitch = baseShin + (gaitInfo.isStance
                        ? gaitInfo.heelStrikeWeight * 0.25 * st.backwardBlend
                        : (0.38 + gaitInfo.swingArc * 0.48) * st.backwardBlend);
                    anklePitch = baseAnkle - gaitInfo.toePushOffWeight * 0.18 * st.backwardBlend;
                } else {
                    // 前進「戰術貓步」與一般移動：腳跟觸地 -> 腳掌滾動 -> 腳尖蹬離
                    const swingSigned = gaitInfo.isStance
                        ? lerpValue(0.32, -0.28, gaitInfo.stancePhase) * moveAmp
                        : lerpValue(-0.28, 0.32, gaitInfo.swingPhase) * moveAmp;

                    thighPitch = baseThigh - swingSigned - (gaitInfo.isStance ? 0.0 : gaitInfo.swingArc * 0.18 * st.moveBlend);
                    shinPitch = baseShin + (gaitInfo.isStance
                        ? gaitInfo.heelStrikeWeight * 0.22 * st.moveBlend + gaitInfo.footRollWeight * 0.12 * st.moveBlend
                        : (0.28 + gaitInfo.swingArc * 0.52) * st.moveBlend);
                    anklePitch = baseAnkle
                        + gaitInfo.heelStrikeWeight * 0.14 * st.moveBlend
                        - gaitInfo.toePushOffWeight * 0.24 * st.moveBlend;
                }

                const jointAlpha = dampAlpha(16.0, dt);

                if (chain.thighPivot && chain.thighPivot !== legPivot) {
                    legPivot.rotation.x = lerpValue(legPivot.rotation.x, 0.0, jointAlpha);
                    legPivot.rotation.z = lerpValue(legPivot.rotation.z, hipRollZ, jointAlpha);
                    chain.thighPivot.rotation.x = lerpValue(chain.thighPivot.rotation.x, thighPitch, jointAlpha);
                } else {
                    legPivot.rotation.x = lerpValue(legPivot.rotation.x, thighPitch, jointAlpha);
                    legPivot.rotation.z = lerpValue(legPivot.rotation.z, hipRollZ, jointAlpha);
                }

                if (chain.shinPivot) {
                    chain.shinPivot.rotation.x = lerpValue(chain.shinPivot.rotation.x, shinPitch, jointAlpha);
                }

                if (chain.anklePivot) {
                    chain.anklePivot.rotation.x = lerpValue(chain.anklePivot.rotation.x, anklePitch, jointAlpha);
                }
            };

            applySingleLeg(soldier.leftLegPivot, leftGait, -1.0);
            applySingleLeg(soldier.rightLegPivot, rightGait, 1.0);
        }

        _updateTorsoHeadAndArms(THREE, soldier, st, dt, ctx, intent) {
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
                    + lerpValue(IK_CONFIG.shoulderBaseY, IK_CONFIG.crouchShoulderBaseY, st.crouchBlend)
                    - IK_CONFIG.slidePelvisDrop * st.slideBlend;
                const originZ = pos.z;

                const dx = ctx.aimTarget.x - originX;
                const dy = ctx.aimTarget.y - originY;
                const dz = ctx.aimTarget.z - originZ;
                const horizDist = Math.max(0.05, Math.hypot(dx, dz));

                const worldYawToTarget = Math.atan2(-dx, -dz);
                const relYaw = wrapAngleRad(worldYawToTarget - baseYaw);

                desiredTorsoYaw = clampValue(relYaw * 0.68, -IK_CONFIG.maxTorsoYaw, IK_CONFIG.maxTorsoYaw);
                desiredHeadYaw = clampValue(relYaw - desiredTorsoYaw, -IK_CONFIG.maxHeadYaw, IK_CONFIG.maxHeadYaw);
                desiredAimPitch = clampValue(Math.atan2(dy, horizDist), IK_CONFIG.minAimPitch, IK_CONFIG.maxAimPitch);
            }

            const aimAlpha = dampAlpha(IK_CONFIG.aimSmoothRate, dt);
            st.torsoYaw = lerpAngleRad(st.torsoYaw, desiredTorsoYaw, aimAlpha);
            st.headYaw = lerpAngleRad(st.headYaw, desiredHeadYaw, aimAlpha);
            st.aimPitch = lerpValue(st.aimPitch, desiredAimPitch, aimAlpha);
            st.torsoPitch = lerpValue(st.torsoPitch, desiredAimPitch * IK_CONFIG.torsoPitchRatio, aimAlpha);
            st.headPitch = lerpValue(st.headPitch, desiredAimPitch * IK_CONFIG.headPitchRatio, aimAlpha);

            // 橫向拼步時腰部與胸腔精準反向扭轉，讓雙肩與槍口在橫移時鎖定前方
            const bodyYaw = soldier.bodyPivot && soldier.bodyPivot.rotation && typeof soldier.bodyPivot.rotation.y === 'number'
                ? soldier.bodyPivot.rotation.y
                : 0.0;
            const counterCrabYaw = -bodyYaw * IK_CONFIG.crabTorsoCounterYawScale * IK_CONFIG.counterYawGain;
            const backArch = IK_CONFIG.backwardSpineArchPitch * st.backwardBlend * st.moveBlend;

            if (soldier.torsoMesh) {
                soldier.torsoMesh.rotation.y = clampValue(
                    st.torsoYaw + counterCrabYaw + st.flinchYaw * 0.45,
                    -Math.PI * 0.65,
                    Math.PI * 0.65
                );
                soldier.torsoMesh.rotation.x = clampValue(
                    st.torsoPitch + backArch - st.flinchPitch * 0.4 - st.fireKick * 0.18,
                    -0.75,
                    0.75
                );
                soldier.torsoMesh.rotation.z = clampValue(st.flinchRoll * 0.4, -0.4, 0.4);
            }

            if (soldier.headGroup) {
                soldier.headGroup.rotation.y = clampValue(
                    st.torsoYaw + st.headYaw + st.flinchYaw * 0.3,
                    -Math.PI * 0.75,
                    Math.PI * 0.75
                );
                soldier.headGroup.rotation.x = clampValue(
                    st.headPitch - st.flinchPitch * 0.45,
                    -0.85,
                    0.85
                );
                soldier.headGroup.rotation.z = clampValue(st.flinchRoll * 0.45, -0.4, 0.4);
            }

            // 槍械持握組保持穩固指向目標
            if (soldier.weaponHoldGroup) {
                const pitchLift = -st.aimPitch;
                const holdAlpha = dampAlpha(20.0, dt);
                soldier.weaponHoldGroup.position.y = lerpValue(
                    soldier.weaponHoldGroup.position.y,
                    1.345 + Math.sin(pitchLift) * 0.11 + st.fireKick * 0.04,
                    holdAlpha
                );
                soldier.weaponHoldGroup.rotation.x = lerpValue(
                    soldier.weaponHoldGroup.rotation.x,
                    pitchLift - st.fireKick * 0.42 + st.forearmReboundPitch * 0.3,
                    holdAlpha
                );
                soldier.weaponHoldGroup.rotation.y = lerpValue(
                    soldier.weaponHoldGroup.rotation.y,
                    -0.03 + st.torsoYaw * 0.25 + st.forearmReboundYaw * 0.28,
                    holdAlpha
                );
            }

            // 上臂與肩關節：承擔槍重，隨步伐產生沉穩且帶阻尼的上下微幅起伏；坐低時上臂貼近肋骨
            const bobScale = (1.0 - (1.0 - IK_CONFIG.crouchBobScale) * st.crouchBlend) * st.moveBlend;
            const shoulderBob = Math.sin(st.gaitPhase * 2.0) * IK_CONFIG.upperBobAmp * bobScale;
            const ribHugOffset = 0.036 * st.crouchBlend;
            const armAlpha = dampAlpha(17.0, dt);

            const applyArmChain = (armPivot, sideSign) => {
                if (!armPivot) return;

                if (!armPivot.userData._basePivotPos) {
                    armPivot.userData._basePivotPos = {
                        x: armPivot.position.x,
                        y: armPivot.position.y,
                        z: armPivot.position.z
                    };
                }
                const basePos = armPivot.userData._basePivotPos;
                armPivot.position.x = basePos.x - sideSign * ribHugOffset;
                armPivot.position.y = basePos.y + shoulderBob;
                armPivot.position.z = basePos.z;

                const chain = resolveAndPrepareArmChain(THREE, armPivot, sideSign);

                const upperTargetPitch = IK_CONFIG.upperArmNeutralPitch
                    - st.aimPitch * 0.52
                    - st.fireKick * 0.22
                    + shoulderBob * 1.25;
                const upperTargetYaw = -sideSign * 0.16 + st.torsoYaw * 0.22;
                const upperTargetRoll = sideSign * lerpValue(
                    IK_CONFIG.upperArmRollOut,
                    IK_CONFIG.crouchUpperArmRollOut,
                    st.crouchBlend
                );

                // 前臂與手腕保持穩定剛性，並在急停/變向時比上臂慢半拍產生細微慣性回彈
                const foreTargetPitch = IK_CONFIG.forearmNeutralFlex
                    - st.aimPitch * 0.42
                    - st.fireKick * 0.32
                    + st.forearmReboundPitch;
                const foreTargetYaw = st.forearmReboundYaw * 0.65;

                if (chain.upperArm && chain.upperArm !== armPivot) {
                    chain.upperArm.rotation.x = lerpValue(chain.upperArm.rotation.x, upperTargetPitch, armAlpha);
                    chain.upperArm.rotation.y = lerpValue(chain.upperArm.rotation.y, upperTargetYaw, armAlpha);
                    chain.upperArm.rotation.z = lerpValue(chain.upperArm.rotation.z, upperTargetRoll, armAlpha);
                } else {
                    armPivot.rotation.x = lerpValue(armPivot.rotation.x, upperTargetPitch, armAlpha);
                    armPivot.rotation.y = lerpValue(armPivot.rotation.y, upperTargetYaw, armAlpha);
                    armPivot.rotation.z = lerpValue(armPivot.rotation.z, upperTargetRoll, armAlpha);
                }

                if (chain.foreArm) {
                    chain.foreArm.rotation.x = lerpValue(chain.foreArm.rotation.x, foreTargetPitch, armAlpha);
                    chain.foreArm.rotation.y = lerpValue(chain.foreArm.rotation.y, foreTargetYaw, armAlpha);
                }

                // 手掌／手腕保持穩定指向，並持續維持後移與內收基準
                if (chain.handPalm) {
                    if (chain.handPalm.position && chain.handPalm.userData._origPalmPos) {
                        const origP = chain.handPalm.userData._origPalmPos;
                        chain.handPalm.position.x = origP.x - sideSign * IK_CONFIG.palmInwardOffsetX;
                        chain.handPalm.position.y = origP.y + IK_CONFIG.palmVerticalOffsetY;
                        chain.handPalm.position.z = origP.z + IK_CONFIG.palmBackOffsetZ;
                    }
                    const wristStabilizePitch = -st.forearmReboundPitch * IK_CONFIG.wristStabilizeGain;
                    const wristStabilizeYaw = -st.forearmReboundYaw * IK_CONFIG.wristStabilizeGain;
                    chain.handPalm.rotation.x = lerpValue(chain.handPalm.rotation.x, wristStabilizePitch, armAlpha);
                    chain.handPalm.rotation.y = lerpValue(chain.handPalm.rotation.y, wristStabilizeYaw, armAlpha);
                }
            };

            applyArmChain(soldier.rightArmPivot, 1.0);
            applyArmChain(soldier.leftArmPivot, -1.0);
        }

        updateSoldier(soldier, deltaTime, ikCtx) {
            const THREE = global.THREE;
            if (!THREE || !soldier || !soldier.alive || !soldier.rootGroup) {
                return;
            }
            const dt = clampValue(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const ctx = ikCtx || {};
            const st = this._getOrCreateState(soldier.id);

            const intent = this._analyzeMovementIntent(soldier, ctx);
            this._updateInertialDynamics(st, dt, intent);
            this._updatePelvisAndLegs(THREE, soldier, st, dt, intent);
            this._updateTorsoHeadAndArms(THREE, soldier, st, dt, ctx, intent);
        }

        updateBatch(deltaTime, contextsByIdOrList) {
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') {
                return;
            }
            const soldiers = this.soldierManager.getAllSoldiers();
            if (!Array.isArray(soldiers)) {
                return;
            }

            const isMap = contextsByIdOrList && typeof contextsByIdOrList.get === 'function';
            const isArray = Array.isArray(contextsByIdOrList);

            for (let i = 0; i < soldiers.length; i = i + 1) {
                const s = soldiers[i];
                if (!s || !s.alive) {
                    continue;
                }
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
        UPPER_LOWER_IK_CONFIG: IK_CONFIG
    };

    TacticalWarfare.EnemyUpperLowerIK = instance;
    TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);

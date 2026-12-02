/**
 * ============================================================================
 * 27_enemy_upper_lower_ik.js
 * 敵軍骨骼關節獨立驅動：
 * 1. 上臂 / 前臂（下臂）獨立動畫與防飛天脫節保護
 * 2. 大腿 / 小腿（膝關節屈伸）獨立動畫，杜絕整條腿像棍子甩動
 * 3. 前進戰術貓步、後退交替探步、橫向拼步（螃蟹步）與坐低蹲行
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

    const MOTION_CONFIG = Object.freeze({
        // 瞄準與胸腔反向扭轉
        maxTorsoYaw: 0.85,
        maxHeadYaw: 0.56,
        minAimPitch: -0.72,
        maxAimPitch: 0.72,
        torsoPitchRatio: 0.22,
        headPitchRatio: 0.68,
        aimSmoothSpeed: 15.0,

        // 上臂 / 前臂獨立動態
        shoulderBobAmp: 0.022,
        upperArmPitchBase: -0.62,
        foreArmBendBase: -0.88,
        forearmLagSpeed: 9.0,

        // 大腿 / 小腿獨立關節與步態
        crouchPelvisDrop: -0.34,
        slidePelvisDrop: -0.22,
        pelvisBobAmp: 0.028,
        pelvisSwayYaw: 0.08,
        pelvisSwayRoll: 0.06,
        backstepCadenceBoost: 1.28,
        backstepStrideScale: 0.68,
        crabLateralAmp: 0.36,

        // 開火後座與受擊回饋（保持克制，不產生奇怪抽搐）
        fireKickStrength: 0.16,
        fireKickDecay: 22.0,
        flinchDecay: 18.0,
        flinchMaxPitch: 0.22,
        flinchMaxYaw: 0.16,
        flinchMaxRoll: 0.14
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
     * 解析手臂上的「上臂」與「前臂（下臂）」節點
     * 只使用既有骨骼/群組，不亂改子節點 position 以防飛天
     */
    function resolveArmLimbs(armPivot) {
        if (!armPivot || !Array.isArray(armPivot.children)) {
            return { upper: null, fore: null };
        }

        let upper = armPivot.upperArm || null;
        let fore = armPivot.foreArm || armPivot.lowerArm || null;

        for (let i = 0; i < armPivot.children.length; i = i + 1) {
            const ch = armPivot.children[i];
            if (!ch || (ch.userData && ch.userData.isIkIgnore)) continue;
            const n = String(ch.name || '').toLowerCase();
            if (!upper && (n.indexOf('upper') !== -1 || n.indexOf('bicep') !== -1 || n.indexOf('shoulder') !== -1)) {
                upper = ch;
            } else if (!fore && (n.indexOf('fore') !== -1 || n.indexOf('lower') !== -1 || n.indexOf('elbow') !== -1)) {
                fore = ch;
            }
        }

        if (!upper && armPivot.children.length > 0) {
            upper = armPivot.children[0];
        }

        if (!fore && upper && Array.isArray(upper.children)) {
            for (let j = 0; j < upper.children.length; j = j + 1) {
                const uCh = upper.children[j];
                if (!uCh || (uCh.userData && uCh.userData.isIkIgnore)) continue;
                const un = String(uCh.name || '').toLowerCase();
                if (un.indexOf('fore') !== -1 || un.indexOf('lower') !== -1 || un.indexOf('elbow') !== -1) {
                    fore = uCh;
                    break;
                }
            }
            if (!fore && upper.children.length > 0) {
                // 若上臂下有獨立子群組（非純手掌網格），作為前臂獨立關節
                const candidate = upper.children[upper.children.length - 1];
                const cn = String(candidate.name || '').toLowerCase();
                if (candidate.isGroup && cn.indexOf('hand') === -1 && cn.indexOf('palm') === -1) {
                    fore = candidate;
                }
            }
        }

        return { upper: upper, fore: fore };
    }

    /**
     * 確保腿部擁有獨立的「大腿（thigh）」與「小腿（shin）」關節節點，
     * 讓大腿與小腿能分開做屈伸與滾動，而不是整根棍子一起甩
     */
    function ensureLegSubJoints(THREE, legPivot) {
        if (!legPivot) return { thigh: null, shin: null };

        if (legPivot.userData && legPivot.userData._legSplitReady) {
            return {
                thigh: legPivot.userData._thighNode || null,
                shin: legPivot.userData._shinNode || null
            };
        }

        const children = Array.isArray(legPivot.children) ? legPivot.children.slice() : [];
        let existingThigh = null;
        let existingShin = null;

        for (let i = 0; i < children.length; i = i + 1) {
            const ch = children[i];
            if (!ch) continue;
            const n = String(ch.name || '').toLowerCase();
            if (!existingThigh && (n.indexOf('thigh') !== -1 || n.indexOf('upperleg') !== -1)) {
                existingThigh = ch;
            } else if (!existingShin && (n.indexOf('shin') !== -1 || n.indexOf('calf') !== -1 || n.indexOf('lowerleg') !== -1)) {
                existingShin = ch;
            }
        }

        if (existingThigh && existingShin) {
            legPivot.userData = legPivot.userData || {};
            legPivot.userData._legSplitReady = true;
            legPivot.userData._thighNode = existingThigh;
            legPivot.userData._shinNode = existingShin;
            return { thigh: existingThigh, shin: existingShin };
        }

        // 若模型原本是整條腿 mesh/group 直接掛在 legPivot 下，拆分出 thighGroup 與 shinPivot
        const thighGroup = new THREE.Group();
        thighGroup.name = (legPivot.name || 'Leg') + '_ThighGroup';

        const shinPivot = new THREE.Group();
        shinPivot.name = (legPivot.name || 'Leg') + '_ShinPivot';
        // 膝關節高度約在腿部 pivot 下方 -0.42 處
        shinPivot.position.set(0, -0.42, 0);

        for (let i = 0; i < children.length; i = i + 1) {
            const ch = children[i];
            if (!ch || (ch.userData && ch.userData.isIkIgnore)) continue;

            // 檢查子物件的局部 Y 範圍，決定是放在大腿群組還是移入小腿樞紐
            let minY = 0;
            if (ch.geometry && ch.geometry.boundingBox) {
                minY = ch.geometry.boundingBox.min.y + (ch.position ? ch.position.y : 0);
            } else if (ch.position && typeof ch.position.y === 'number') {
                minY = ch.position.y;
            }

            if (minY < -0.46) {
                legPivot.remove(ch);
                if (ch.position) {
                    ch.position.y = ch.position.y + 0.42;
                }
                shinPivot.add(ch);
            } else {
                legPivot.remove(ch);
                thighGroup.add(ch);
            }
        }

        thighGroup.add(shinPivot);
        legPivot.add(thighGroup);

        legPivot.userData = legPivot.userData || {};
        legPivot.userData._legSplitReady = true;
        legPivot.userData._thighNode = thighGroup;
        legPivot.userData._shinNode = shinPivot;

        return { thigh: thighGroup, shin: shinPivot };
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
                        const dmg = payload && typeof payload.damage === 'number' ? payload.damage : 20;
                        const intensity = clamp(dmg / 55, 0.2, 1.2);
                        const dirSign = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
                            ? clamp(payload.hitDir.x, -1, 1)
                            : 0;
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
                    phase: Math.random() * Math.PI * 2,
                    moveBlend: 0,
                    crouchBlend: 0,
                    slideBlend: 0,
                    torsoYaw: 0,
                    torsoPitch: 0,
                    headYaw: 0,
                    headPitch: 0,
                    aimPitch: 0,
                    prevVx: 0,
                    prevVz: 0,
                    forearmLagX: 0,
                    forearmLagY: 0,
                    fireKick: 0,
                    flinchPitch: 0,
                    flinchYaw: 0,
                    flinchRoll: 0
                };
                this._states.set(id, st);
            }
            return st;
        }

        triggerEnemyFireKick(soldierId) {
            if (!soldierId) return;
            const st = this._getState(soldierId);
            st.fireKick = clamp(st.fireKick + MOTION_CONFIG.fireKickStrength, 0, 0.35);
            st.forearmLagX = clamp(st.forearmLagX + 0.14, -0.25, 0.25);
        }

        triggerHitFlinch(soldierId, intensity, dirSign) {
            if (!soldierId) return;
            const st = this._getState(soldierId);
            const mag = clamp(typeof intensity === 'number' ? intensity : 0.6, 0.15, 1.2);
            const side = typeof dirSign === 'number' ? clamp(dirSign, -1, 1) : 0;

            st.flinchPitch = clamp(st.flinchPitch + MOTION_CONFIG.flinchMaxPitch * mag, -MOTION_CONFIG.flinchMaxPitch, MOTION_CONFIG.flinchMaxPitch);
            st.flinchYaw = clamp(st.flinchYaw + side * MOTION_CONFIG.flinchMaxYaw * mag, -MOTION_CONFIG.flinchMaxYaw, MOTION_CONFIG.flinchMaxYaw);
            st.flinchRoll = clamp(st.flinchRoll - side * MOTION_CONFIG.flinchMaxRoll * mag, -MOTION_CONFIG.flinchMaxRoll, MOTION_CONFIG.flinchMaxRoll);
        }

        _updateKinematics(soldier, st, dt, ctx) {
            st.fireKick *= Math.exp(-MOTION_CONFIG.fireKickDecay * dt);
            const flinchDec = Math.exp(-MOTION_CONFIG.flinchDecay * dt);
            st.flinchPitch *= flinchDec;
            st.flinchYaw *= flinchDec;
            st.flinchRoll *= flinchDec;

            const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
            const vx = vel && typeof vel.x === 'number' ? vel.x : 0;
            const vz = vel && typeof vel.z === 'number' ? vel.z : 0;

            const ax = (vx - st.prevVx) / Math.max(dt, 0.008);
            const az = (vz - st.prevVz) / Math.max(dt, 0.008);
            st.prevVx = vx;
            st.prevVz = vz;

            // 前臂比上臂慢半拍產生細微慣性回彈
            const lagAlpha = 1 - Math.exp(-MOTION_CONFIG.forearmLagSpeed * dt);
            const targetLagX = clamp(-az * 0.014 + st.fireKick * 0.4, -0.2, 0.22);
            const targetLagY = clamp(-ax * 0.014, -0.2, 0.2);
            st.forearmLagX = lerp(st.forearmLagX, targetLagX, lagAlpha);
            st.forearmLagY = lerp(st.forearmLagY, targetLagY, lagAlpha);
        }

        _classifyLocomotion(soldier, ctx) {
            const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
            const vx = vel && typeof vel.x === 'number' ? vel.x : 0;
            const vz = vel && typeof vel.z === 'number' ? vel.z : 0;
            const horizSpeed = Math.hypot(vx, vz);
            const rawSpeed = typeof ctx.moveSpeed === 'number' && ctx.moveSpeed > 0 ? ctx.moveSpeed : horizSpeed;

            const isCrouching = Boolean(ctx.isCrouching || soldier.isCrouching);
            const isSliding = Boolean(ctx.isSliding);

            const yaw = soldier.rootGroup && soldier.rootGroup.rotation
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0);

            let fwdSpeed = 0;
            let rightSpeed = 0;
            if (horizSpeed > 0.12) {
                const fwdX = -Math.sin(yaw);
                const fwdZ = -Math.cos(yaw);
                const rightX = Math.cos(yaw);
                const rightZ = -Math.sin(yaw);
                fwdSpeed = vx * fwdX + vz * fwdZ;
                rightSpeed = vx * rightX + vz * rightZ;
            } else if (rawSpeed > 0.12) {
                fwdSpeed = rawSpeed;
            }

            const absFwd = Math.abs(fwdSpeed);
            const absRight = Math.abs(rightSpeed);

            // 明確區分：橫向拼步（螃蟹步）、後退探步、前進戰術貓步
            const isStrafing = absRight > Math.max(0.22, absFwd * 0.68);
            const isRetreating = !isStrafing && fwdSpeed < -0.16;
            const isAdvancing = !isStrafing && !isRetreating && (fwdSpeed > 0.16 || rawSpeed > 0.16);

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

        _updateLowerBody(THREE, soldier, st, dt, loc) {
            const moving = loc.speed > 0.12 || loc.isSliding;
            st.moveBlend = lerp(st.moveBlend, moving ? 1.0 : 0.0, 1 - Math.exp(-12 * dt));
            st.crouchBlend = lerp(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, 1 - Math.exp(-13 * dt));
            st.slideBlend = lerp(st.slideBlend, loc.isSliding ? 1.0 : 0.0, 1 - Math.exp(-15 * dt));

            // 步頻：後退較快頻率小步探步，前進緊湊沉穩
            let freq = 5.8 + clamp(loc.speed * 1.15, 0, 4.0);
            if (loc.isRetreating) {
                freq *= MOTION_CONFIG.backstepCadenceBoost;
            } else if (loc.isStrafing) {
                freq *= 1.15;
            } else if (st.crouchBlend > 0.35) {
                freq *= 0.9;
            }

            if (moving) {
                st.phase += freq * dt;
            }

            const p = st.phase;
            const s = Math.sin(p);
            const c = Math.cos(p);

            // 骨盆下沉（坐低身姿如半坐空氣椅但脊椎挺直）與左右微擺、垂直緩衝
            const pelvisDrop =
                MOTION_CONFIG.crouchPelvisDrop * st.crouchBlend +
                MOTION_CONFIG.slidePelvisDrop * st.slideBlend;

            const stepBob = moving
                ? Math.abs(s) * MOTION_CONFIG.pelvisBobAmp * (1.0 - 0.55 * st.crouchBlend) * st.moveBlend
                : 0;

            const swayYaw = s * MOTION_CONFIG.pelvisSwayYaw * st.moveBlend;
            const swayRoll = -c * MOTION_CONFIG.pelvisSwayRoll * st.moveBlend;

            if (soldier.bodyPivot) {
                let posturePitch = 0;
                if (loc.isAdvancing) {
                    // 前進侵略性前傾重心（坐低身姿保持脊椎挺直）
                    posturePitch = lerp(0.05, 0.15, st.moveBlend) * (1.0 - 0.72 * st.crouchBlend);
                } else if (loc.isRetreating) {
                    // 後退重心壓後、背微拱
                    posturePitch = lerp(-0.04, -0.12, st.moveBlend) * (1.0 - 0.55 * st.crouchBlend);
                }

                const crabYaw = loc.isStrafing
                    ? clamp(loc.rightSpeed * 0.16, -0.24, 0.24) * st.moveBlend
                    : 0;

                soldier.bodyPivot.position.x = lerp(soldier.bodyPivot.position.x, c * 0.016 * st.moveBlend, 1 - Math.exp(-14 * dt));
                soldier.bodyPivot.position.y = lerp(soldier.bodyPivot.position.y, pelvisDrop - stepBob, 1 - Math.exp(-14 * dt));
                soldier.bodyPivot.position.z = lerp(soldier.bodyPivot.position.z, 0, 1 - Math.exp(-14 * dt));

                soldier.bodyPivot.rotation.x = lerp(
                    soldier.bodyPivot.rotation.x,
                    posturePitch + 0.34 * st.slideBlend + st.flinchPitch * 0.4,
                    1 - Math.exp(-13 * dt)
                );
                soldier.bodyPivot.rotation.y = lerp(
                    soldier.bodyPivot.rotation.y,
                    swayYaw + crabYaw,
                    1 - Math.exp(-13 * dt)
                );
                soldier.bodyPivot.rotation.z = lerp(
                    soldier.bodyPivot.rotation.z,
                    swayRoll + st.flinchRoll * 0.4,
                    1 - Math.exp(-13 * dt)
                );
            }

            // 雙腿各自獨立拆出「大腿」與「小腿」動畫，不再整根棍子一起甩
            const lSub = ensureLegSubJoints(THREE, soldier.leftLegPivot);
            const rSub = ensureLegSubJoints(THREE, soldier.rightLegPivot);

            const baseCrouchLeg = 0.14 + 0.72 * st.crouchBlend;
            const baseCrouchShin = 0.22 + 0.88 * st.crouchBlend;
            const strideScale = loc.isRetreating
                ? MOTION_CONFIG.backstepStrideScale
                : (st.crouchBlend > 0.35 ? 0.65 : 1.0);

            let lHipX = -baseCrouchLeg;
            let rHipX = -baseCrouchLeg;
            let lShinX = baseCrouchShin;
            let rShinX = baseCrouchShin;
            let lHipZ = 0;
            let rHipZ = 0;

            if (moving && st.slideBlend <= 0.25) {
                if (loc.isStrafing) {
                    // 橫向拼步（螃蟹步）：一腳側跨發力、另一腳跟進併攏，雙膝深蹲彈性
                    const sideSign = loc.rightSpeed >= 0 ? 1 : -1;
                    const lead = Math.max(0, s);
                    const follow = Math.max(0, -s);

                    if (sideSign > 0) {
                        rHipZ = -MOTION_CONFIG.crabLateralAmp * lead * st.moveBlend;
                        lHipZ = -MOTION_CONFIG.crabLateralAmp * 0.65 * follow * st.moveBlend;
                    } else {
                        lHipZ = MOTION_CONFIG.crabLateralAmp * lead * st.moveBlend;
                        rHipZ = MOTION_CONFIG.crabLateralAmp * 0.65 * follow * st.moveBlend;
                    }
                    lHipX = -(baseCrouchLeg + Math.abs(c) * 0.22 * st.moveBlend);
                    rHipX = -(baseCrouchLeg + Math.abs(s) * 0.22 * st.moveBlend);
                    lShinX = baseCrouchShin + Math.max(0, -c) * 0.45 * st.moveBlend;
                    rShinX = baseCrouchShin + Math.max(0, -s) * 0.45 * st.moveBlend;
                } else if (loc.isRetreating) {
                    // 後退：較快頻率、較小步幅交替向後探步，小腿先輕觸後方再承重
                    const stepAmp = clamp(loc.speed * 0.13, 0.12, 0.36) * strideScale;
                    const lProbe = Math.max(0, -s);
                    const rProbe = Math.max(0, s);
                    lHipX = -(baseCrouchLeg * 0.85 + s * stepAmp * st.moveBlend - lProbe * 0.12);
                    rHipX = -(baseCrouchLeg * 0.85 - s * stepAmp * st.moveBlend - rProbe * 0.12);
                    lShinX = baseCrouchShin + (0.35 + lProbe * 0.45) * st.moveBlend;
                    rShinX = baseCrouchShin + (0.35 + rProbe * 0.45) * st.moveBlend;
                } else {
                    // 前進與一般移動：雙膝微彎吸震、腳跟觸地 -> 腳掌滾動 -> 腳尖蹬離
                    const stepAmp = clamp(loc.speed * 0.16, 0.16, 0.52) * strideScale;
                    const lSwing = s * stepAmp * st.moveBlend;
                    const rSwing = -s * stepAmp * st.moveBlend;
                    lHipX = -(baseCrouchLeg + lSwing + Math.max(0, s) * 0.2 * st.moveBlend);
                    rHipX = -(baseCrouchLeg + rSwing + Math.max(0, -s) * 0.2 * st.moveBlend);
                    lShinX = baseCrouchShin + (0.28 + Math.max(0, -c) * 0.52) * st.moveBlend;
                    rShinX = baseCrouchShin + (0.28 + Math.max(0, c) * 0.52) * st.moveBlend;
                }
            }

            const alpha = 1 - Math.exp(-15 * dt);

            if (soldier.leftLegPivot) {
                soldier.leftLegPivot.rotation.x = lerp(soldier.leftLegPivot.rotation.x, lHipX, alpha);
                soldier.leftLegPivot.rotation.z = lerp(soldier.leftLegPivot.rotation.z, lHipZ, alpha);
            }
            if (lSub.thigh) {
                lSub.thigh.rotation.x = lerp(lSub.thigh.rotation.x, 0, alpha);
            }
            if (lSub.shin) {
                lSub.shin.rotation.x = lerp(lSub.shin.rotation.x, lShinX, alpha);
            }

            if (soldier.rightLegPivot) {
                soldier.rightLegPivot.rotation.x = lerp(soldier.rightLegPivot.rotation.x, rHipX, alpha);
                soldier.rightLegPivot.rotation.z = lerp(soldier.rightLegPivot.rotation.z, rHipZ, alpha);
            }
            if (rSub.thigh) {
                rSub.thigh.rotation.x = lerp(rSub.thigh.rotation.x, 0, alpha);
            }
            if (rSub.shin) {
                rSub.shin.rotation.x = lerp(rSub.shin.rotation.x, rShinX, alpha);
            }
        }

        _updateUpperBodyAndArms(THREE, soldier, st, dt, ctx, loc) {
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
                    (loc.isCrouching ? 1.04 : 1.38) -
                    MOTION_CONFIG.slidePelvisDrop * st.slideBlend;
                const shoulderZ = pos.z;

                const dx = ctx.aimTarget.x - shoulderX;
                const dy = ctx.aimTarget.y - shoulderY;
                const dz = ctx.aimTarget.z - shoulderZ;
                const horizDist = Math.max(0.05, Math.hypot(dx, dz));

                const worldYawToTarget = Math.atan2(-dx, -dz);
                const relYaw = normalizeAngle(worldYawToTarget - baseYaw);

                desiredTorsoYaw = clamp(relYaw * 0.65, -MOTION_CONFIG.maxTorsoYaw, MOTION_CONFIG.maxTorsoYaw);
                desiredHeadYaw = clamp(relYaw - desiredTorsoYaw, -MOTION_CONFIG.maxHeadYaw, MOTION_CONFIG.maxHeadYaw);
                desiredPitch = clamp(Math.atan2(dy, horizDist), MOTION_CONFIG.minAimPitch, MOTION_CONFIG.maxAimPitch);
            }

            const aimAlpha = 1 - Math.exp(-MOTION_CONFIG.aimSmoothSpeed * dt);
            st.torsoYaw = lerpAngle(st.torsoYaw, desiredTorsoYaw, aimAlpha);
            st.headYaw = lerpAngle(st.headYaw, desiredHeadYaw, aimAlpha);
            st.aimPitch = lerp(st.aimPitch, desiredPitch, aimAlpha);
            st.torsoPitch = lerp(st.torsoPitch, desiredPitch * MOTION_CONFIG.torsoPitchRatio, aimAlpha);
            st.headPitch = lerp(st.headPitch, desiredPitch * MOTION_CONFIG.headPitchRatio, aimAlpha);

            // 橫向拼步時腰與胸腔反向扭轉，讓雙肩與槍口鎖定目標
            const bodyPivotYaw = soldier.bodyPivot && soldier.bodyPivot.rotation ? soldier.bodyPivot.rotation.y : 0;
            const counterCrabYaw = -bodyPivotYaw * 0.88;
            const backArchPitch = loc.isRetreating ? -0.07 * st.moveBlend : 0;

            if (soldier.torsoMesh) {
                soldier.torsoMesh.rotation.y = clamp(
                    st.torsoYaw + counterCrabYaw + st.flinchYaw * 0.5,
                    -Math.PI * 0.65,
                    Math.PI * 0.65
                );
                soldier.torsoMesh.rotation.x = clamp(
                    st.torsoPitch + backArchPitch - st.flinchPitch * 0.45 - st.fireKick * 0.2,
                    -0.75,
                    0.75
                );
                soldier.torsoMesh.rotation.z = st.flinchRoll * 0.4;
            }

            if (soldier.headGroup) {
                soldier.headGroup.rotation.y = clamp(
                    st.torsoYaw + st.headYaw + st.flinchYaw * 0.3,
                    -Math.PI * 0.75,
                    Math.PI * 0.75
                );
                soldier.headGroup.rotation.x = clamp(st.headPitch - st.flinchPitch * 0.5, -0.85, 0.85);
                soldier.headGroup.rotation.z = st.flinchRoll * 0.5;
            }

            // 槍身高度與俯仰保持穩定指向目標
            if (soldier.weaponHoldGroup) {
                const pitchLift = -st.aimPitch;
                soldier.weaponHoldGroup.position.y = lerp(
                    soldier.weaponHoldGroup.position.y,
                    1.345 + Math.sin(pitchLift) * 0.12 + st.fireKick * 0.05,
                    1 - Math.exp(-18 * dt)
                );
                soldier.weaponHoldGroup.rotation.x = lerp(
                    soldier.weaponHoldGroup.rotation.x,
                    pitchLift - st.fireKick * 0.45 + st.forearmLagX * 0.35,
                    1 - Math.exp(-18 * dt)
                );
                soldier.weaponHoldGroup.rotation.y = lerp(
                    soldier.weaponHoldGroup.rotation.y,
                    -0.04 + st.torsoYaw * 0.28 + st.forearmLagY * 0.3,
                    1 - Math.exp(-18 * dt)
                );
            }

            // 雙臂：上臂承擔槍重隨步伐起伏（坐低時夾緊肋骨），前臂（下臂）獨立屈伸與慣性回彈，絕不改動位置導致飛天
            const weightBob = Math.sin(st.phase * 2.0) * MOTION_CONFIG.shoulderBobAmp * st.moveBlend;
            const ribClamp = 0.032 * st.crouchBlend;
            const armAlpha = 1 - Math.exp(-16 * dt);

            const applySingleArm = (armPivot, sideSign) => {
                if (!armPivot) return;

                if (!armPivot.userData._basePos) {
                    armPivot.userData._basePos = armPivot.position.clone();
                }
                const base = armPivot.userData._basePos;
                armPivot.position.x = base.x - sideSign * ribClamp;
                armPivot.position.y = base.y + weightBob;
                armPivot.position.z = base.z;

                const limbs = resolveArmLimbs(armPivot);
                const upperTargetX = MOTION_CONFIG.upperArmPitchBase - st.aimPitch * 0.55 - st.fireKick * 0.25 + weightBob * 1.4;
                const upperTargetY = -sideSign * 0.18 + st.torsoYaw * 0.25;
                const upperTargetZ = sideSign * 0.14 * (1.0 - 0.5 * st.crouchBlend);

                const foreTargetX = MOTION_CONFIG.foreArmBendBase - st.aimPitch * 0.45 + st.forearmLagX - st.fireKick * 0.35;
                const foreTargetY = st.forearmLagY * 0.5;

                if (limbs.upper && limbs.upper !== armPivot) {
                    limbs.upper.rotation.x = lerp(limbs.upper.rotation.x, upperTargetX, armAlpha);
                    limbs.upper.rotation.y = lerp(limbs.upper.rotation.y, upperTargetY, armAlpha);
                    limbs.upper.rotation.z = lerp(limbs.upper.rotation.z, upperTargetZ, armAlpha);
                } else {
                    armPivot.rotation.x = lerp(armPivot.rotation.x, upperTargetX, armAlpha);
                    armPivot.rotation.y = lerp(armPivot.rotation.y, upperTargetY, armAlpha);
                    armPivot.rotation.z = lerp(armPivot.rotation.z, upperTargetZ, armAlpha);
                }

                if (limbs.fore) {
                    limbs.fore.rotation.x = lerp(limbs.fore.rotation.x, foreTargetX, armAlpha);
                    limbs.fore.rotation.y = lerp(limbs.fore.rotation.y, foreTargetY, armAlpha);
                }
            };

            applySingleArm(soldier.rightArmPivot, 1);
            applySingleArm(soldier.leftArmPivot, -1);
        }

        updateSoldier(soldier, deltaTime, ikCtx) {
            const THREE = global.THREE;
            if (!THREE || !soldier || !soldier.alive || !soldier.rootGroup) {
                return;
            }
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const ctx = ikCtx || {};
            const st = this._getState(soldier.id);

            this._updateKinematics(soldier, st, dt, ctx);
            const loc = this._classifyLocomotion(soldier, ctx);
            this._updateLowerBody(THREE, soldier, st, dt, loc);
            this._updateUpperBodyAndArms(THREE, soldier, st, dt, ctx, loc);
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
        UPPER_LOWER_IK_CONFIG: MOTION_CONFIG
    };

    TacticalWarfare.EnemyUpperLowerIK = instance;
    TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);

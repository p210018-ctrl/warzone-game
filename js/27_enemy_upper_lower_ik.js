/**
 * ============================================================================
 * 27_enemy_upper_lower_ik.js
 * 敵軍全身關節獨立解耦與戰術步態動作系統（完整重構版，無縮寫關節連動）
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

    const TACTICAL_IK_PARAMETERS = Object.freeze({
        // 視線追蹤與胸腰反向扭轉
        maximumTorsoYawAngle: 0.78,
        maximumHeadYawAngle: 0.56,
        minimumAimPitchAngle: -0.68,
        maximumAimPitchAngle: 0.68,
        torsoAimPitchRatio: 0.16,
        headAimPitchRatio: 0.68,
        aimTrackingRate: 15.0,
        lateralCounterYawGain: 0.92,

        // 肩關節、上臂、前臂、手腕掌心與慣性回彈
        standingShoulderHeight: 1.345,
        lowCrouchShoulderHeight: 1.01,
        upperArmAimPitchGain: 0.40,
        upperArmTorsoYawGain: 0.16,
        upperArmAbductionAngle: 0.07,
        lowCrouchUpperArmAbductionAngle: 0.015,
        ribCageHugOffset: 0.042,
        upperArmBobAmplitude: 0.016,
        lowCrouchBobScale: 0.32,
        foreArmAimPitchGain: 0.32,
        wristPalmStabilizeGain: 0.52,
        foreArmSpringStiffness: 58.0,
        foreArmSpringDamping: 14.0,
        foreArmReboundImpulseGain: 0.18,

        // 骨盆與低重心「坐低身姿」
        lowCrouchPelvisDrop: -0.33,
        slidePelvisDrop: -0.22,
        pelvisVerticalBobAmplitude: 0.022,
        pelvisLateralSwayAmplitude: 0.020,
        pelvisYawSwayAmplitude: 0.062,
        pelvisRollSwayAmplitude: 0.046,

        // 前進「戰術貓步」、後退「交替向後探步」、橫向「拼步」
        forwardAggressiveLeanPitch: 0.14,
        lowCrouchSpineUprightFactor: 0.82,
        backwardWeightBackPitch: -0.09,
        backwardSpineArchPitch: -0.07,
        backwardProbeCadenceMultiplier: 1.30,
        backwardProbeStrideScale: 0.58,
        lowCrouchStrideScale: 0.56,
        crabStepSideSwingAngle: 0.24,
        crabStepCadenceMultiplier: 1.16,
        crabStepTorsoCounterGain: 0.90,

        // 大腿、小腿、腳踝腳掌三段關節基準角度
        kneeJointOffsetY: -0.365,
        ankleJointOffsetY: -0.345,
        standingThighAngle: -0.06,
        standingShinAngle: 0.10,
        standingAnkleFootAngle: -0.04,
        lowCrouchThighAngle: -1.12,
        lowCrouchShinAngle: 1.36,
        lowCrouchAnkleFootAngle: -0.24,

        // 開火後座與受擊硬直
        fireRecoilImpulse: 0.14,
        fireRecoilDecayRate: 22.0,
        hitFlinchDecayRate: 16.0,
        hitFlinchPitchLimit: 0.20,
        hitFlinchYawLimit: 0.16,
        hitFlinchRollLimit: 0.12
    });

    function clampNumber(value, minimumValue, maximumValue) {
        if (typeof value !== 'number' || Number.isNaN(value)) {
            return minimumValue;
        }
        if (value < minimumValue) {
            return minimumValue;
        }
        if (value > maximumValue) {
            return maximumValue;
        }
        return value;
    }

    function interpolateLinear(startValue, endValue, blendFactor) {
        return startValue + (endValue - startValue) * blendFactor;
    }

    function computeDampingAlpha(ratePerSecond, deltaSeconds) {
        const safeRate = Math.max(0.001, ratePerSecond);
        const safeDelta = clampNumber(deltaSeconds, 0.0001, 0.1);
        return 1.0 - Math.exp(-safeRate * safeDelta);
    }

    function normalizeAngleRadians(angleRadians) {
        let normalized = angleRadians;
        while (normalized > Math.PI) {
            normalized -= Math.PI * 2.0;
        }
        while (normalized < -Math.PI) {
            normalized += Math.PI * 2.0;
        }
        return normalized;
    }

    function interpolateAngleRadians(currentAngle, targetAngle, alpha) {
        const deltaAngle = normalizeAngleRadians(targetAngle - currentAngle);
        return normalizeAngleRadians(currentAngle + deltaAngle * alpha);
    }

    function smoothStepNormalized(edgeStart, edgeEnd, inputValue) {
        const span = edgeEnd - edgeStart;
        if (Math.abs(span) < 1e-6) {
            return inputValue >= edgeEnd ? 1.0 : 0.0;
        }
        const ratio = clampNumber((inputValue - edgeStart) / span, 0.0, 1.0);
        return ratio * ratio * (3.0 - 2.0 * ratio);
    }

    function findDescendantByNameTokens(rootObject, nameTokens) {
        if (!rootObject || !Array.isArray(rootObject.children)) {
            return null;
        }
        for (let index = 0; index < rootObject.children.length; index = index + 1) {
            const childObject = rootObject.children[index];
            if (!childObject) {
                continue;
            }
            const lowerName = String(childObject.name || '').toLowerCase();
            for (let tokenIndex = 0; tokenIndex < nameTokens.length; tokenIndex = tokenIndex + 1) {
                if (lowerName.indexOf(nameTokens[tokenIndex]) !== -1) {
                    return childObject;
                }
            }
            const nestedMatch = findDescendantByNameTokens(childObject, nameTokens);
            if (nestedMatch) {
                return nestedMatch;
            }
        }
        return null;
    }

    /**
     * 解析手臂獨立關節鏈：肩關節/上臂、前臂、手腕手掌
     * 保留既有握槍對齊基準，並支援獨立動態解耦
     */
    function prepareArmJointChain(armPivotGroup) {
        if (!armPivotGroup) {
            return {
                shoulderJointGroup: null,
                upperArmGroup: null,
                foreArmGroup: null,
                wristPalmGroup: null
            };
        }
        if (!armPivotGroup.userData) {
            armPivotGroup.userData = {};
        }
        if (armPivotGroup.userData.preparedArmJointChain) {
            return armPivotGroup.userData.preparedArmJointChain;
        }

        const upperArmGroup = findDescendantByNameTokens(
            armPivotGroup,
            ['upperjoint', 'upperarm', 'upper_arm']
        ) || armPivotGroup;

        const foreArmGroup = findDescendantByNameTokens(
            armPivotGroup,
            ['forearmjoint', 'forearm', 'fore_arm', 'lowerarm', 'lower_arm']
        ) || null;

        const wristPalmGroup = findDescendantByNameTokens(
            armPivotGroup,
            ['handjoint', 'handmesh', 'wrist', 'palm', 'hand']
        ) || null;

        const chainRecord = {
            shoulderJointGroup: armPivotGroup,
            upperArmGroup: upperArmGroup,
            foreArmGroup: foreArmGroup,
            wristPalmGroup: wristPalmGroup,
            initialShoulderPosition: {
                x: armPivotGroup.position.x,
                y: armPivotGroup.position.y,
                z: armPivotGroup.position.z
            },
            initialUpperArmRotation: {
                x: upperArmGroup.rotation.x,
                y: upperArmGroup.rotation.y,
                z: upperArmGroup.rotation.z
            },
            initialForeArmRotation: foreArmGroup
                ? {
                    x: foreArmGroup.rotation.x,
                    y: foreArmGroup.rotation.y,
                    z: foreArmGroup.rotation.z
                }
                : { x: 0.0, y: 0.0, z: 0.0 },
            initialWristPalmRotation: wristPalmGroup
                ? {
                    x: wristPalmGroup.rotation.x,
                    y: wristPalmGroup.rotation.y,
                    z: wristPalmGroup.rotation.z
                }
                : { x: 0.0, y: 0.0, z: 0.0 }
        };

        armPivotGroup.userData.preparedArmJointChain = chainRecord;
        return chainRecord;
    }

    /**
     * 建立「大腿 -> 小腿 -> 腳踝腳掌」三段獨立關節階層
     * 確保每一步都能呈現「腳跟觸地 -> 腳掌滾動 -> 腳尖蹬離」
     */
    function prepareLegJointChain(threeLibrary, legPivotGroup, sideLabel) {
        if (!legPivotGroup) {
            return {
                thighJointGroup: null,
                shinJointGroup: null,
                ankleFootGroup: null
            };
        }
        if (!legPivotGroup.userData) {
            legPivotGroup.userData = {};
        }
        if (legPivotGroup.userData.preparedLegJointChain) {
            return legPivotGroup.userData.preparedLegJointChain;
        }
        if (!threeLibrary) {
            return {
                thighJointGroup: legPivotGroup,
                shinJointGroup: null,
                ankleFootGroup: null
            };
        }

        const thighJointGroup = new threeLibrary.Group();
        thighJointGroup.name = (legPivotGroup.name || sideLabel || 'Leg') + '_ThighJoint';

        const shinJointGroup = new threeLibrary.Group();
        shinJointGroup.name = (legPivotGroup.name || sideLabel || 'Leg') + '_ShinJoint';
        shinJointGroup.position.set(0.0, TACTICAL_IK_PARAMETERS.kneeJointOffsetY, 0.0);

        const ankleFootGroup = new threeLibrary.Group();
        ankleFootGroup.name = (legPivotGroup.name || sideLabel || 'Leg') + '_AnkleFootJoint';
        ankleFootGroup.position.set(0.0, TACTICAL_IK_PARAMETERS.ankleJointOffsetY, 0.0);

        const existingChildren = Array.isArray(legPivotGroup.children)
            ? legPivotGroup.children.slice()
            : [];

        for (let childIndex = 0; childIndex < existingChildren.length; childIndex = childIndex + 1) {
            const childObject = existingChildren[childIndex];
            if (!childObject) {
                continue;
            }
            const lowerName = String(childObject.name || '').toLowerCase();
            const localY = childObject.position && typeof childObject.position.y === 'number'
                ? childObject.position.y
                : 0.0;

            legPivotGroup.remove(childObject);

            const isFootOrBoot = localY <= -0.58
                || lowerName.indexOf('boot') !== -1
                || lowerName.indexOf('foot') !== -1
                || lowerName.indexOf('ankle') !== -1
                || lowerName.indexOf('toe') !== -1;

            const isShinOrKnee = !isFootOrBoot
                && (localY <= -0.22
                    || lowerName.indexOf('shin') !== -1
                    || lowerName.indexOf('calf') !== -1
                    || lowerName.indexOf('knee') !== -1);

            if (isFootOrBoot) {
                childObject.position.y = localY
                    - (TACTICAL_IK_PARAMETERS.kneeJointOffsetY + TACTICAL_IK_PARAMETERS.ankleJointOffsetY);
                ankleFootGroup.add(childObject);
            } else if (isShinOrKnee) {
                childObject.position.y = localY - TACTICAL_IK_PARAMETERS.kneeJointOffsetY;
                shinJointGroup.add(childObject);
            } else {
                thighJointGroup.add(childObject);
            }
        }

        shinJointGroup.add(ankleFootGroup);
        thighJointGroup.add(shinJointGroup);
        legPivotGroup.add(thighJointGroup);

        const chainRecord = {
            thighJointGroup: thighJointGroup,
            shinJointGroup: shinJointGroup,
            ankleFootGroup: ankleFootGroup
        };

        legPivotGroup.userData.preparedLegJointChain = chainRecord;
        return chainRecord;
    }

    /**
     * 計算單一腿部步態力學階段：
     * [0.0, 0.5) 支撐相：腳跟觸地 -> 腳掌滾動 -> 腳尖蹬離
     * [0.5, 1.0) 擺動相：抬腿離地 -> 前擺/後探 -> 落地前準備
     */
    function evaluateLegStepMechanics(gaitPhaseRadians) {
        const fullCycle = Math.PI * 2.0;
        const normalizedPhase = (((gaitPhaseRadians / fullCycle) % 1.0) + 1.0) % 1.0;

        const isStancePhase = normalizedPhase < 0.5;
        const stanceProgress = isStancePhase ? normalizedPhase * 2.0 : 1.0;
        const swingProgress = !isStancePhase ? (normalizedPhase - 0.5) * 2.0 : 0.0;

        const heelStrikeWeight = 1.0 - smoothStepNormalized(0.0, 0.28, stanceProgress);
        const footRollWeight = smoothStepNormalized(0.16, 0.52, stanceProgress)
            * (1.0 - smoothStepNormalized(0.66, 0.94, stanceProgress));
        const toePushOffWeight = smoothStepNormalized(0.62, 1.0, stanceProgress);

        const swingLiftArc = Math.sin(swingProgress * Math.PI);
        const rearForefootProbeWeight = smoothStepNormalized(0.55, 0.95, swingProgress);

        return {
            isStancePhase: isStancePhase,
            stanceProgress: stanceProgress,
            swingProgress: swingProgress,
            heelStrikeWeight: heelStrikeWeight,
            footRollWeight: footRollWeight,
            toePushOffWeight: toePushOffWeight,
            swingLiftArc: swingLiftArc,
            rearForefootProbeWeight: rearForefootProbeWeight
        };
    }

    class EnemyUpperLowerIKSystem {
        constructor() {
            this.initialized = false;
            this.soldierManager = null;
            this._soldierStateMap = new Map();
            this._eventUnsubscribers = [];
        }

        initialize(options) {
            const config = options || {};
            this.soldierManager = config.soldierManager || TacticalWarfare.EnemySoldierMesh || null;

            if (!this.initialized) {
                this._bindEventListeners();
                this.initialized = true;
            }
            return this;
        }

        // 相容既有外部呼叫 init(...)
        init(options) {
            return this.initialize(options);
        }

        _bindEventListeners() {
            if (!EventBus || !Events) {
                return;
            }

            if (Events.ENEMY_HIT) {
                this._eventUnsubscribers.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        const soldierId = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!soldierId) {
                            return;
                        }
                        const damageValue = payload && typeof payload.damage === 'number' ? payload.damage : 25.0;
                        const flinchIntensity = clampNumber(damageValue / 50.0, 0.2, 1.25);
                        const lateralSign = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
                            ? clampNumber(payload.hitDir.x, -1.0, 1.0)
                            : 0.0;
                        this.triggerHitFlinch(soldierId, flinchIntensity, lateralSign);
                    })
                );
            }

            if (Events.ENEMY_KILL) {
                this._eventUnsubscribers.push(
                    EventBus.on(Events.ENEMY_KILL, (payload) => {
                        const soldierId = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (soldierId) {
                            this._soldierStateMap.delete(soldierId);
                        }
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._eventUnsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this._soldierStateMap.clear();
                    })
                );
            }
        }

        _getOrCreateSoldierState(soldierId) {
            let state = this._soldierStateMap.get(soldierId);
            if (!state) {
                state = {
                    gaitPhase: Math.random() * Math.PI * 2.0,
                    movementBlend: 0.0,
                    lowCrouchBlend: 0.0,
                    slideBlend: 0.0,
                    forwardBlend: 0.0,
                    backwardBlend: 0.0,
                    lateralCrabBlend: 0.0,

                    torsoYawAngle: 0.0,
                    torsoPitchAngle: 0.0,
                    headYawAngle: 0.0,
                    headPitchAngle: 0.0,
                    aimPitchAngle: 0.0,

                    previousVelocityX: 0.0,
                    previousVelocityZ: 0.0,
                    filteredAccelX: 0.0,
                    filteredAccelZ: 0.0,

                    // 前臂相對上臂慢半拍的慣性回彈彈簧狀態
                    foreArmReboundPitch: 0.0,
                    foreArmReboundYaw: 0.0,
                    foreArmVelocityPitch: 0.0,
                    foreArmVelocityYaw: 0.0,

                    fireRecoilAmount: 0.0,
                    hitFlinchPitch: 0.0,
                    hitFlinchYaw: 0.0,
                    hitFlinchRoll: 0.0
                };
                this._soldierStateMap.set(soldierId, state);
            }
            return state;
        }

        triggerEnemyFireKick(soldierId) {
            if (!soldierId) {
                return;
            }
            const state = this._getOrCreateSoldierState(soldierId);
            state.fireRecoilAmount = clampNumber(
                state.fireRecoilAmount + TACTICAL_IK_PARAMETERS.fireRecoilImpulse,
                0.0,
                0.38
            );
            state.foreArmVelocityPitch = clampNumber(state.foreArmVelocityPitch + 1.65, -4.0, 4.0);
        }

        triggerHitFlinch(soldierId, intensityValue, directionSign) {
            if (!soldierId) {
                return;
            }
            const state = this._getOrCreateSoldierState(soldierId);
            const magnitude = clampNumber(typeof intensityValue === 'number' ? intensityValue : 0.65, 0.15, 1.25);
            const sideSign = typeof directionSign === 'number' ? clampNumber(directionSign, -1.0, 1.0) : 0.0;

            state.hitFlinchPitch = clampNumber(
                state.hitFlinchPitch + TACTICAL_IK_PARAMETERS.hitFlinchPitchLimit * magnitude,
                -TACTICAL_IK_PARAMETERS.hitFlinchPitchLimit,
                TACTICAL_IK_PARAMETERS.hitFlinchPitchLimit
            );
            state.hitFlinchYaw = clampNumber(
                state.hitFlinchYaw + sideSign * TACTICAL_IK_PARAMETERS.hitFlinchYawLimit * magnitude,
                -TACTICAL_IK_PARAMETERS.hitFlinchYawLimit,
                TACTICAL_IK_PARAMETERS.hitFlinchYawLimit
            );
            state.hitFlinchRoll = clampNumber(
                state.hitFlinchRoll - sideSign * TACTICAL_IK_PARAMETERS.hitFlinchRollLimit * magnitude,
                -TACTICAL_IK_PARAMETERS.hitFlinchRollLimit,
                TACTICAL_IK_PARAMETERS.hitFlinchRollLimit
            );
        }

        _analyzeMovementIntent(soldier, context) {
            const velocity = context.moveVelocity || context.velocity || soldier.velocity || null;
            const velocityX = velocity && typeof velocity.x === 'number' ? velocity.x : 0.0;
            const velocityZ = velocity && typeof velocity.z === 'number' ? velocity.z : 0.0;
            const horizontalSpeed = Math.hypot(velocityX, velocityZ);

            const explicitSpeed = typeof context.moveSpeed === 'number' && !Number.isNaN(context.moveSpeed)
                ? Math.max(0.0, context.moveSpeed)
                : 0.0;
            const speed = horizontalSpeed > 0.05 ? horizontalSpeed : explicitSpeed;

            const isLowCrouching = Boolean(context.isCrouching || soldier.isCrouching);
            const isSliding = Boolean(context.isSliding || soldier.isSliding);

            const rootYaw = soldier.rootGroup
                && soldier.rootGroup.rotation
                && typeof soldier.rootGroup.rotation.y === 'number'
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

            let forwardSpeed = 0.0;
            let rightSpeed = 0.0;

            if (horizontalSpeed > 0.08) {
                const forwardAxisX = -Math.sin(rootYaw);
                const forwardAxisZ = -Math.cos(rootYaw);
                const rightAxisX = Math.cos(rootYaw);
                const rightAxisZ = -Math.sin(rootYaw);

                forwardSpeed = velocityX * forwardAxisX + velocityZ * forwardAxisZ;
                rightSpeed = velocityX * rightAxisX + velocityZ * rightAxisZ;
            } else if (speed > 0.08) {
                forwardSpeed = speed;
            }

            const isMoving = speed > 0.12 || isSliding;
            const isLateralCrabStep = isMoving
                && Math.abs(rightSpeed) > Math.max(0.18, Math.abs(forwardSpeed) * 0.65);
            const isBackwardProbeStep = isMoving && !isLateralCrabStep && forwardSpeed < -0.14;
            const isForwardTacticalCatWalk = isMoving && !isLateralCrabStep && !isBackwardProbeStep;

            return {
                velocityX: velocityX,
                velocityZ: velocityZ,
                speed: speed,
                forwardSpeed: forwardSpeed,
                rightSpeed: rightSpeed,
                isMoving: isMoving,
                isForwardTacticalCatWalk: isForwardTacticalCatWalk,
                isBackwardProbeStep: isBackwardProbeStep,
                isLateralCrabStep: isLateralCrabStep,
                isLowCrouching: isLowCrouching,
                isSliding: isSliding
            };
        }

        _updateInertialReboundDynamics(state, deltaSeconds, intent) {
            const safeDelta = Math.max(0.006, deltaSeconds);

            state.fireRecoilAmount *= Math.exp(-TACTICAL_IK_PARAMETERS.fireRecoilDecayRate * safeDelta);
            const flinchDecayFactor = Math.exp(-TACTICAL_IK_PARAMETERS.hitFlinchDecayRate * safeDelta);
            state.hitFlinchPitch *= flinchDecayFactor;
            state.hitFlinchYaw *= flinchDecayFactor;
            state.hitFlinchRoll *= flinchDecayFactor;

            // 急停或變向時加速度反轉，前臂透過二階彈簧阻尼比上臂慢半拍回彈
            const rawAccelerationX = (intent.velocityX - state.previousVelocityX) / safeDelta;
            const rawAccelerationZ = (intent.velocityZ - state.previousVelocityZ) / safeDelta;
            state.previousVelocityX = intent.velocityX;
            state.previousVelocityZ = intent.velocityZ;

            const accelAlpha = computeDampingAlpha(16.0, safeDelta);
            state.filteredAccelX = interpolateLinear(state.filteredAccelX, rawAccelerationX, accelAlpha);
            state.filteredAccelZ = interpolateLinear(state.filteredAccelZ, rawAccelerationZ, accelAlpha);

            const desiredForeArmPitch = clampNumber(
                -state.filteredAccelZ * 0.020 + state.fireRecoilAmount * TACTICAL_IK_PARAMETERS.foreArmReboundImpulseGain,
                -0.22,
                0.22
            );
            const desiredForeArmYaw = clampNumber(
                -state.filteredAccelX * 0.018,
                -0.20,
                0.20
            );

            const springForcePitch = (desiredForeArmPitch - state.foreArmReboundPitch)
                * TACTICAL_IK_PARAMETERS.foreArmSpringStiffness
                - state.foreArmVelocityPitch * TACTICAL_IK_PARAMETERS.foreArmSpringDamping;

            const springForceYaw = (desiredForeArmYaw - state.foreArmReboundYaw)
                * TACTICAL_IK_PARAMETERS.foreArmSpringStiffness
                - state.foreArmVelocityYaw * TACTICAL_IK_PARAMETERS.foreArmSpringDamping;

            state.foreArmVelocityPitch = clampNumber(
                state.foreArmVelocityPitch + springForcePitch * safeDelta,
                -5.0,
                5.0
            );
            state.foreArmVelocityYaw = clampNumber(
                state.foreArmVelocityYaw + springForceYaw * safeDelta,
                -5.0,
                5.0
            );

            state.foreArmReboundPitch = clampNumber(
                state.foreArmReboundPitch + state.foreArmVelocityPitch * safeDelta,
                -0.24,
                0.24
            );
            state.foreArmReboundYaw = clampNumber(
                state.foreArmReboundYaw + state.foreArmVelocityYaw * safeDelta,
                -0.22,
                0.22
            );
        }

        _updatePelvisAndLegsGait(threeLibrary, soldier, state, deltaSeconds, intent) {
            const blendAlpha = computeDampingAlpha(12.0, deltaSeconds);
            const fastBlendAlpha = computeDampingAlpha(15.0, deltaSeconds);

            state.movementBlend = interpolateLinear(
                state.movementBlend,
                intent.isMoving ? 1.0 : 0.0,
                blendAlpha
            );
            state.lowCrouchBlend = interpolateLinear(
                state.lowCrouchBlend,
                intent.isLowCrouching ? 1.0 : 0.0,
                blendAlpha
            );
            state.slideBlend = interpolateLinear(
                state.slideBlend,
                intent.isSliding ? 1.0 : 0.0,
                fastBlendAlpha
            );
            state.forwardBlend = interpolateLinear(
                state.forwardBlend,
                intent.isForwardTacticalCatWalk ? 1.0 : 0.0,
                blendAlpha
            );
            state.backwardBlend = interpolateLinear(
                state.backwardBlend,
                intent.isBackwardProbeStep ? 1.0 : 0.0,
                blendAlpha
            );
            state.lateralCrabBlend = interpolateLinear(
                state.lateralCrabBlend,
                intent.isLateralCrabStep ? 1.0 : 0.0,
                blendAlpha
            );

            const normalizedSpeed = clampNumber(intent.speed / 4.2, 0.0, 1.4);
            let stepCadence = 3.6 + normalizedSpeed * 4.8;
            if (intent.isBackwardProbeStep) {
                stepCadence *= TACTICAL_IK_PARAMETERS.backwardProbeCadenceMultiplier;
            } else if (intent.isLateralCrabStep) {
                stepCadence *= TACTICAL_IK_PARAMETERS.crabStepCadenceMultiplier;
            } else if (intent.isLowCrouching) {
                stepCadence *= 0.88;
            }

            if (intent.isMoving && state.movementBlend > 0.02) {
                state.gaitPhase += stepCadence * deltaSeconds * (0.35 + 0.65 * state.movementBlend);
            }

            const leftLegMechanics = evaluateLegStepMechanics(state.gaitPhase);
            const rightLegMechanics = evaluateLegStepMechanics(state.gaitPhase + Math.PI);

            // 骨盆大幅下沉（坐低身姿如半坐空氣椅）與隨步伐左右微幅擺動、垂直緩衝
            const crouchDropY = TACTICAL_IK_PARAMETERS.lowCrouchPelvisDrop * state.lowCrouchBlend;
            const slideDropY = TACTICAL_IK_PARAMETERS.slidePelvisDrop * state.slideBlend;

            const bobScale = (1.0 - (1.0 - TACTICAL_IK_PARAMETERS.lowCrouchBobScale) * state.lowCrouchBlend)
                * state.movementBlend;
            const verticalCushionBounce = Math.abs(Math.sin(state.gaitPhase))
                * TACTICAL_IK_PARAMETERS.pelvisVerticalBobAmplitude
                * bobScale;

            const lateralPelvisSwayX = Math.sin(state.gaitPhase)
                * TACTICAL_IK_PARAMETERS.pelvisLateralSwayAmplitude
                * state.movementBlend;
            const pelvisYawSway = Math.sin(state.gaitPhase)
                * TACTICAL_IK_PARAMETERS.pelvisYawSwayAmplitude
                * state.movementBlend;
            const pelvisRollSway = -Math.cos(state.gaitPhase)
                * TACTICAL_IK_PARAMETERS.pelvisRollSwayAmplitude
                * state.movementBlend;

            // 坐低身姿脊椎保持挺直；前進具侵略性前傾；後退重心後壓微拱背
            const spineStraightFactor = 1.0
                - TACTICAL_IK_PARAMETERS.lowCrouchSpineUprightFactor * state.lowCrouchBlend;
            const forwardLeanPitch = TACTICAL_IK_PARAMETERS.forwardAggressiveLeanPitch
                * state.forwardBlend
                * state.movementBlend
                * spineStraightFactor;
            const backwardLeanPitch = TACTICAL_IK_PARAMETERS.backwardWeightBackPitch
                * state.backwardBlend
                * state.movementBlend
                * (1.0 - 0.5 * state.lowCrouchBlend);
            const crabStepYaw = intent.isLateralCrabStep
                ? clampNumber(intent.rightSpeed * 0.16, -0.22, 0.22) * state.lateralCrabBlend
                : 0.0;

            if (soldier.bodyPivot) {
                const targetPelvisY = crouchDropY + slideDropY - verticalCushionBounce;
                const targetPelvisPitch = forwardLeanPitch
                    + backwardLeanPitch
                    + 0.30 * state.slideBlend
                    + state.hitFlinchPitch * 0.35;
                const targetPelvisYaw = pelvisYawSway + crabStepYaw;
                const targetPelvisRoll = pelvisRollSway + state.hitFlinchRoll * 0.35;

                soldier.bodyPivot.position.x = interpolateLinear(
                    soldier.bodyPivot.position.x,
                    lateralPelvisSwayX,
                    fastBlendAlpha
                );
                soldier.bodyPivot.position.y = interpolateLinear(
                    soldier.bodyPivot.position.y,
                    targetPelvisY,
                    fastBlendAlpha
                );
                soldier.bodyPivot.position.z = interpolateLinear(
                    soldier.bodyPivot.position.z,
                    0.0,
                    fastBlendAlpha
                );

                soldier.bodyPivot.rotation.x = interpolateLinear(
                    soldier.bodyPivot.rotation.x,
                    targetPelvisPitch,
                    blendAlpha
                );
                soldier.bodyPivot.rotation.y = interpolateLinear(
                    soldier.bodyPivot.rotation.y,
                    targetPelvisYaw,
                    blendAlpha
                );
                soldier.bodyPivot.rotation.z = interpolateLinear(
                    soldier.bodyPivot.rotation.z,
                    targetPelvisRoll,
                    blendAlpha
                );
            }

            const strideScale = intent.isBackwardProbeStep
                ? TACTICAL_IK_PARAMETERS.backwardProbeStrideScale
                : (intent.isLowCrouching ? TACTICAL_IK_PARAMETERS.lowCrouchStrideScale : 1.0);
            const stepAmplitude = clampNumber(0.12 + normalizedSpeed * 0.24, 0.12, 0.38)
                * strideScale
                * state.movementBlend;
            const jointAlpha = computeDampingAlpha(15.0, deltaSeconds);

            const applySingleLegChain = (legPivotGroup, legMechanics, sideSign, sideLabel) => {
                if (!legPivotGroup) {
                    return;
                }
                const legChain = prepareLegJointChain(threeLibrary, legPivotGroup, sideLabel);

                const baseThighAngle = interpolateLinear(
                    TACTICAL_IK_PARAMETERS.standingThighAngle,
                    TACTICAL_IK_PARAMETERS.lowCrouchThighAngle,
                    state.lowCrouchBlend
                );
                const baseShinAngle = interpolateLinear(
                    TACTICAL_IK_PARAMETERS.standingShinAngle,
                    TACTICAL_IK_PARAMETERS.lowCrouchShinAngle,
                    state.lowCrouchBlend
                );
                const baseAnkleFootAngle = interpolateLinear(
                    TACTICAL_IK_PARAMETERS.standingAnkleFootAngle,
                    TACTICAL_IK_PARAMETERS.lowCrouchAnkleFootAngle,
                    state.lowCrouchBlend
                );

                let targetThighAngle = baseThighAngle;
                let targetShinAngle = baseShinAngle;
                let targetAnkleFootAngle = baseAnkleFootAngle;
                let targetLegRollZ = 0.0;

                if (intent.isLateralCrabStep && state.lateralCrabBlend > 0.05) {
                    // 橫向「拼步」（螃蟹步）：側跨發力與跟進併攏，雙膝保持深蹲彈性
                    const stepRightSign = intent.rightSpeed >= 0.0 ? 1.0 : -1.0;
                    const leadFactor = legMechanics.swingLiftArc;
                    const followFactor = legMechanics.footRollWeight + legMechanics.toePushOffWeight * 0.5;

                    if (stepRightSign > 0.0) {
                        targetLegRollZ = sideSign > 0.0
                            ? -TACTICAL_IK_PARAMETERS.crabStepSideSwingAngle * leadFactor * state.lateralCrabBlend
                            : -TACTICAL_IK_PARAMETERS.crabStepSideSwingAngle * 0.55 * followFactor * state.lateralCrabBlend;
                    } else {
                        targetLegRollZ = sideSign < 0.0
                            ? TACTICAL_IK_PARAMETERS.crabStepSideSwingAngle * leadFactor * state.lateralCrabBlend
                            : TACTICAL_IK_PARAMETERS.crabStepSideSwingAngle * 0.55 * followFactor * state.lateralCrabBlend;
                    }

                    targetThighAngle = baseThighAngle - legMechanics.swingLiftArc * 0.22 * state.lateralCrabBlend;
                    targetShinAngle = baseShinAngle + legMechanics.swingLiftArc * 0.36 * state.lateralCrabBlend;
                    targetAnkleFootAngle = baseAnkleFootAngle - legMechanics.swingLiftArc * 0.14 * state.lateralCrabBlend;
                } else if (intent.isBackwardProbeStep && state.backwardBlend > 0.05) {
                    // 後退「交替向後探步」：較快頻率、較小步幅，前腳掌先輕觸後方地面確認落點再承重
                    const probeLift = legMechanics.isStancePhase
                        ? 0.0
                        : legMechanics.swingLiftArc * stepAmplitude * 0.76;
                    const probeReachBack = legMechanics.isStancePhase
                        ? 0.0
                        : legMechanics.rearForefootProbeWeight * 0.16 * state.backwardBlend;

                    targetThighAngle = baseThighAngle + probeLift - probeReachBack;
                    targetShinAngle = baseShinAngle + (legMechanics.isStancePhase
                        ? legMechanics.heelStrikeWeight * 0.20 * state.backwardBlend
                        : (0.28 + legMechanics.swingLiftArc * 0.40) * state.backwardBlend);
                    targetAnkleFootAngle = baseAnkleFootAngle
                        + legMechanics.rearForefootProbeWeight * 0.10 * state.backwardBlend
                        - legMechanics.toePushOffWeight * 0.18 * state.backwardBlend;
                } else {
                    // 前進「戰術貓步」：腳跟觸地 -> 腳掌滾動 -> 腳尖蹬離
                    const swingAngle = legMechanics.isStancePhase
                        ? interpolateLinear(0.28, -0.24, legMechanics.stanceProgress) * stepAmplitude
                        : interpolateLinear(-0.24, 0.28, legMechanics.swingProgress) * stepAmplitude;

                    targetThighAngle = baseThighAngle
                        - swingAngle
                        - (legMechanics.isStancePhase ? 0.0 : legMechanics.swingLiftArc * 0.14 * state.movementBlend);
                    targetShinAngle = baseShinAngle + (legMechanics.isStancePhase
                        ? legMechanics.heelStrikeWeight * 0.18 * state.movementBlend
                            + legMechanics.footRollWeight * 0.10 * state.movementBlend
                        : (0.22 + legMechanics.swingLiftArc * 0.42) * state.movementBlend);
                    targetAnkleFootAngle = baseAnkleFootAngle
                        + legMechanics.heelStrikeWeight * 0.13 * state.movementBlend
                        - legMechanics.toePushOffWeight * 0.22 * state.movementBlend;
                }

                legPivotGroup.rotation.x = interpolateLinear(legPivotGroup.rotation.x, 0.0, jointAlpha);
                legPivotGroup.rotation.z = interpolateLinear(legPivotGroup.rotation.z, targetLegRollZ, jointAlpha);

                if (legChain.thighJointGroup) {
                    legChain.thighJointGroup.rotation.x = interpolateLinear(
                        legChain.thighJointGroup.rotation.x,
                        targetThighAngle,
                        jointAlpha
                    );
                }
                if (legChain.shinJointGroup) {
                    legChain.shinJointGroup.rotation.x = interpolateLinear(
                        legChain.shinJointGroup.rotation.x,
                        targetShinAngle,
                        jointAlpha
                    );
                }
                if (legChain.ankleFootGroup) {
                    legChain.ankleFootGroup.rotation.x = interpolateLinear(
                        legChain.ankleFootGroup.rotation.x,
                        targetAnkleFootAngle,
                        jointAlpha
                    );
                }
            };

            applySingleLegChain(soldier.leftLegPivot, leftLegMechanics, -1.0, 'LeftLeg');
            applySingleLegChain(soldier.rightLegPivot, rightLegMechanics, 1.0, 'RightLeg');
        }

        _updateTorsoHeadAndArms(soldier, state, deltaSeconds, context, intent) {
            const hasAimTarget = Boolean(context.hasTarget && context.aimTarget);
            const position = soldier.position || (soldier.rootGroup && soldier.rootGroup.position) || null;
            const baseYaw = soldier.rootGroup
                && soldier.rootGroup.rotation
                && typeof soldier.rootGroup.rotation.y === 'number'
                ? soldier.rootGroup.rotation.y
                : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

            let desiredTorsoYaw = 0.0;
            let desiredHeadYaw = 0.0;
            let desiredAimPitch = 0.0;

            if (hasAimTarget && position) {
                const originX = position.x;
                const originY = (typeof position.y === 'number' ? position.y : 0.0)
                    + interpolateLinear(
                        TACTICAL_IK_PARAMETERS.standingShoulderHeight,
                        TACTICAL_IK_PARAMETERS.lowCrouchShoulderHeight,
                        state.lowCrouchBlend
                    )
                    - TACTICAL_IK_PARAMETERS.slidePelvisDrop * state.slideBlend;
                const originZ = position.z;

                const deltaX = context.aimTarget.x - originX;
                const deltaY = context.aimTarget.y - originY;
                const deltaZ = context.aimTarget.z - originZ;
                const horizontalDistance = Math.max(0.05, Math.hypot(deltaX, deltaZ));

                const worldYawToTarget = Math.atan2(-deltaX, -deltaZ);
                const relativeYaw = normalizeAngleRadians(worldYawToTarget - baseYaw);

                desiredTorsoYaw = clampNumber(
                    relativeYaw * 0.65,
                    -TACTICAL_IK_PARAMETERS.maximumTorsoYawAngle,
                    TACTICAL_IK_PARAMETERS.maximumTorsoYawAngle
                );
                desiredHeadYaw = clampNumber(
                    relativeYaw - desiredTorsoYaw,
                    -TACTICAL_IK_PARAMETERS.maximumHeadYawAngle,
                    TACTICAL_IK_PARAMETERS.maximumHeadYawAngle
                );
                desiredAimPitch = clampNumber(
                    Math.atan2(deltaY, horizontalDistance),
                    TACTICAL_IK_PARAMETERS.minimumAimPitchAngle,
                    TACTICAL_IK_PARAMETERS.maximumAimPitchAngle
                );
            }

            const aimAlpha = computeDampingAlpha(TACTICAL_IK_PARAMETERS.aimTrackingRate, deltaSeconds);
            state.torsoYawAngle = interpolateAngleRadians(state.torsoYawAngle, desiredTorsoYaw, aimAlpha);
            state.headYawAngle = interpolateAngleRadians(state.headYawAngle, desiredHeadYaw, aimAlpha);
            state.aimPitchAngle = interpolateLinear(state.aimPitchAngle, desiredAimPitch, aimAlpha);
            state.torsoPitchAngle = interpolateLinear(
                state.torsoPitchAngle,
                desiredAimPitch * TACTICAL_IK_PARAMETERS.torsoAimPitchRatio,
                aimAlpha
            );
            state.headPitchAngle = interpolateLinear(
                state.headPitchAngle,
                desiredAimPitch * TACTICAL_IK_PARAMETERS.headAimPitchRatio,
                aimAlpha
            );

            // 橫向拼步時腰部與胸腔精準反向扭轉，讓雙肩與槍口鎖定正前方
            const pelvisYawAngle = soldier.bodyPivot
                && soldier.bodyPivot.rotation
                && typeof soldier.bodyPivot.rotation.y === 'number'
                ? soldier.bodyPivot.rotation.y
                : 0.0;
            const counterCrabYaw = -pelvisYawAngle
                * TACTICAL_IK_PARAMETERS.crabStepTorsoCounterGain
                * TACTICAL_IK_PARAMETERS.lateralCounterYawGain;
            const backwardArchPitch = TACTICAL_IK_PARAMETERS.backwardSpineArchPitch
                * state.backwardBlend
                * state.movementBlend;

            if (soldier.torsoMesh) {
                soldier.torsoMesh.rotation.y = clampNumber(
                    state.torsoYawAngle + counterCrabYaw + state.hitFlinchYaw * 0.40,
                    -Math.PI * 0.6,
                    Math.PI * 0.6
                );
                soldier.torsoMesh.rotation.x = clampNumber(
                    state.torsoPitchAngle + backwardArchPitch - state.hitFlinchPitch * 0.35 - state.fireRecoilAmount * 0.15,
                    -0.7,
                    0.7
                );
                soldier.torsoMesh.rotation.z = clampNumber(state.hitFlinchRoll * 0.35, -0.35, 0.35);
            }

            if (soldier.headGroup) {
                soldier.headGroup.rotation.y = clampNumber(
                    state.torsoYawAngle + state.headYawAngle + state.hitFlinchYaw * 0.25,
                    -Math.PI * 0.7,
                    Math.PI * 0.7
                );
                soldier.headGroup.rotation.x = clampNumber(
                    state.headPitchAngle - state.hitFlinchPitch * 0.40,
                    -0.8,
                    0.8
                );
                soldier.headGroup.rotation.z = clampNumber(state.hitFlinchRoll * 0.40, -0.35, 0.35);
            }

            if (soldier.weaponHoldGroup) {
                const weaponHoldAlpha = computeDampingAlpha(20.0, deltaSeconds);
                const pitchLiftAngle = -state.aimPitchAngle;
                soldier.weaponHoldGroup.position.y = interpolateLinear(
                    soldier.weaponHoldGroup.position.y,
                    1.345 + Math.sin(pitchLiftAngle) * 0.09 + state.fireRecoilAmount * 0.035,
                    weaponHoldAlpha
                );
                soldier.weaponHoldGroup.rotation.x = interpolateLinear(
                    soldier.weaponHoldGroup.rotation.x,
                    pitchLiftAngle - state.fireRecoilAmount * 0.36 + state.foreArmReboundPitch * 0.25,
                    weaponHoldAlpha
                );
                soldier.weaponHoldGroup.rotation.y = interpolateLinear(
                    soldier.weaponHoldGroup.rotation.y,
                    -0.05 + state.torsoYawAngle * 0.20 + state.foreArmReboundYaw * 0.22,
                    weaponHoldAlpha
                );
            }

            // 上臂與肩關節承擔槍械重量並隨步伐產生沉穩起伏；坐低時上臂緊夾肋骨兩側
            const upperBobScale = (1.0 - (1.0 - TACTICAL_IK_PARAMETERS.lowCrouchBobScale) * state.lowCrouchBlend)
                * state.movementBlend;
            const shoulderWeightBobY = Math.sin(state.gaitPhase * 2.0)
                * TACTICAL_IK_PARAMETERS.upperArmBobAmplitude
                * upperBobScale;
            const armJointAlpha = computeDampingAlpha(16.0, deltaSeconds);

            const applyArmJointChain = (armPivotGroup, sideSign) => {
                if (!armPivotGroup) {
                    return;
                }
                const armChain = prepareArmJointChain(armPivotGroup);
                const basePos = armChain.initialShoulderPosition;

                const targetShoulderX = basePos.x
                    - sideSign * TACTICAL_IK_PARAMETERS.ribCageHugOffset * state.lowCrouchBlend;
                const targetShoulderY = basePos.y + shoulderWeightBobY;

                armChain.shoulderJointGroup.position.x = interpolateLinear(
                    armChain.shoulderJointGroup.position.x,
                    targetShoulderX,
                    armJointAlpha
                );
                armChain.shoulderJointGroup.position.y = interpolateLinear(
                    armChain.shoulderJointGroup.position.y,
                    targetShoulderY,
                    armJointAlpha
                );
                armChain.shoulderJointGroup.position.z = basePos.z;

                const abductionRollZ = sideSign * interpolateLinear(
                    TACTICAL_IK_PARAMETERS.upperArmAbductionAngle,
                    TACTICAL_IK_PARAMETERS.lowCrouchUpperArmAbductionAngle,
                    state.lowCrouchBlend
                );

                if (armChain.upperArmGroup) {
                    const targetUpperPitch = armChain.initialUpperArmRotation.x
                        - state.aimPitchAngle * TACTICAL_IK_PARAMETERS.upperArmAimPitchGain
                        - state.fireRecoilAmount * 0.16;
                    const targetUpperYaw = armChain.initialUpperArmRotation.y
                        + state.torsoYawAngle * TACTICAL_IK_PARAMETERS.upperArmTorsoYawGain;
                    const targetUpperRoll = armChain.initialUpperArmRotation.z + abductionRollZ;

                    armChain.upperArmGroup.rotation.x = interpolateLinear(
                        armChain.upperArmGroup.rotation.x,
                        targetUpperPitch,
                        armJointAlpha
                    );
                    armChain.upperArmGroup.rotation.y = interpolateLinear(
                        armChain.upperArmGroup.rotation.y,
                        targetUpperYaw,
                        armJointAlpha
                    );
                    armChain.upperArmGroup.rotation.z = interpolateLinear(
                        armChain.upperArmGroup.rotation.z,
                        targetUpperRoll,
                        armJointAlpha
                    );
                }

                // 前臂維持剛性指向，並在急停/變向/開火時比上臂慢半拍產生慣性回彈
                if (armChain.foreArmGroup) {
                    const targetForeArmPitch = armChain.initialForeArmRotation.x
                        - state.aimPitchAngle * TACTICAL_IK_PARAMETERS.foreArmAimPitchGain
                        - state.fireRecoilAmount * 0.24
                        + state.foreArmReboundPitch;
                    const targetForeArmYaw = armChain.initialForeArmRotation.y
                        + state.foreArmReboundYaw * 0.65;

                    armChain.foreArmGroup.rotation.x = interpolateLinear(
                        armChain.foreArmGroup.rotation.x,
                        targetForeArmPitch,
                        armJointAlpha
                    );
                    armChain.foreArmGroup.rotation.y = interpolateLinear(
                        armChain.foreArmGroup.rotation.y,
                        targetForeArmYaw,
                        armJointAlpha
                    );
                }

                // 手腕與手掌反向穩定，保持槍口指向穩固
                if (armChain.wristPalmGroup) {
                    const targetWristPitch = armChain.initialWristPalmRotation.x
                        - state.foreArmReboundPitch * TACTICAL_IK_PARAMETERS.wristPalmStabilizeGain;
                    const targetWristYaw = armChain.initialWristPalmRotation.y
                        - state.foreArmReboundYaw * TACTICAL_IK_PARAMETERS.wristPalmStabilizeGain;

                    armChain.wristPalmGroup.rotation.x = interpolateLinear(
                        armChain.wristPalmGroup.rotation.x,
                        targetWristPitch,
                        armJointAlpha
                    );
                    armChain.wristPalmGroup.rotation.y = interpolateLinear(
                        armChain.wristPalmGroup.rotation.y,
                        targetWristYaw,
                        armJointAlpha
                    );
                }
            };

            applyArmJointChain(soldier.rightArmPivot, 1.0, 'RightArm');
            applyArmJointChain(soldier.leftArmPivot, -1.0, 'LeftArm');
        }

        updateSoldier(soldier, deltaTime, ikContext) {
            const threeLibrary = global.THREE;
            if (!threeLibrary || !soldier || !soldier.alive || !soldier.rootGroup) {
                return;
            }
            const safeDelta = clampNumber(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            const context = ikContext || {};
            const state = this._getOrCreateSoldierState(soldier.id);

            const intent = this._analyzeMovementIntent(soldier, context);
            this._updateInertialReboundDynamics(state, safeDelta, intent);
            this._updatePelvisAndLegsGait(threeLibrary, soldier, state, safeDelta, intent);
            this._updateTorsoHeadAndArms(soldier, state, safeDelta, context, intent);
        }

        updateBatch(deltaTime, contextsByIdOrList) {
            if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') {
                return;
            }
            const soldiers = this.soldierManager.getAllSoldiers();
            if (!Array.isArray(soldiers)) {
                return;
            }

            const isContextMap = contextsByIdOrList && typeof contextsByIdOrList.get === 'function';
            const isContextArray = Array.isArray(contextsByIdOrList);

            for (let index = 0; index < soldiers.length; index = index + 1) {
                const soldier = soldiers[index];
                if (!soldier || !soldier.alive) {
                    continue;
                }
                let context = null;
                if (isContextMap) {
                    context = contextsByIdOrList.get(soldier.id) || null;
                } else if (isContextArray) {
                    context = contextsByIdOrList.find(
                        (item) => item && (item.id === soldier.id || item.soldierId === soldier.id)
                    ) || null;
                }
                this.updateSoldier(soldier, deltaTime, context);
            }
        }

        dispose() {
            for (let index = 0; index < this._eventUnsubscribers.length; index = index + 1) {
                if (typeof this._eventUnsubscribers[index] === 'function') {
                    this._eventUnsubscribers[index]();
                }
            }
            this._eventUnsubscribers = [];
            this._soldierStateMap.clear();
            this.initialized = false;
        }
    }

    const instance = new EnemyUpperLowerIKSystem();
    const moduleExport = {
        EnemyUpperLowerIKClass: EnemyUpperLowerIKSystem,
        instance: instance,
        UPPER_LOWER_IK_CONFIG: TACTICAL_IK_PARAMETERS
    };

    TacticalWarfare.EnemyUpperLowerIK = instance;
    TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);

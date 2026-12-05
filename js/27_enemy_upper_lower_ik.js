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
    standingShoulderY: 1.24,
    crouchShoulderY: 1.02,

    baseLowPelvisY: -0.06,
    crouchPelvisY: -0.22,
    slidePelvisY: -0.25,
    pelvisBobAmp: 0.036,
    pelvisSwayXAmp: 0.028,
    pelvisPushZAmp: 0.036,
    pelvisYawAmp: 0.115,
    pelvisRollAmp: 0.055,

    // 原始基準保留（供橫向移動 100% 原樣使用）
    torsoForwardLeanBaseRad: -10.5 * DEG2RAD,
    torsoForwardLeanMoveRad: -12.0 * DEG2RAD,

    legSpreadHalfAngleRad: 16.0 * DEG2RAD,
    legTwistOutRad: 6.0 * DEG2RAD,

    cadenceBase: 3.40,
    cadenceSpeedGain: 1.95,
    crouchCadenceMult: 0.96,
    backwardCadenceMult: 0.96,
    backwardStrideScale: 0.85,
    crouchStrideScale: 0.88,

    // =========================================================================
    // 走路（Walk）與跑步（Run）分離步態與持槍姿態設定
    // =========================================================================
    walkToRunStartSpeed: 2.25,
    walkToRunEndSpeed: 3.15,

    // 站立／走路／跑步身體前傾（負值為向前傾）
    idleTorsoLeanRad: -5.5 * DEG2RAD,
    walkTorsoLeanRad: -9.5 * DEG2RAD,
    runTorsoLeanRad: -21.5 * DEG2RAD,

    // 走路與跑步步頻
    walkCadenceBase: 2.35,
    walkCadenceSpeedGain: 1.50,
    runCadenceBase: 4.15,
    runCadenceSpeedGain: 2.05,

    // 走路與跑步站姿與步幅參數（嚴格落在 37_main_bootstrap 關節夾限內）
    walkBasePelvisY: -0.024,
    runBasePelvisY: -0.072,
    walkLegSpreadRad: 10.5 * DEG2RAD,
    runLegSpreadRad: 12.8 * DEG2RAD,
    walkLegTwistOutRad: 4.2 * DEG2RAD,
    runLegTwistOutRad: 5.5 * DEG2RAD,

    walkBaseThighRad: 38.0 * DEG2RAD,
    walkBaseKneeRad: -34.0 * DEG2RAD,
    runBaseThighRad: 44.0 * DEG2RAD,
    runBaseKneeRad: -40.0 * DEG2RAD,

    walkStanceDuty: 0.56,
    runStanceDuty: 0.42,

    // 走路腿部曲線（自然步幅、柔和蹬地、低幅折膝）
    walkThighFrontReachRad: 18.0 * DEG2RAD,
    walkThighPushBackRad: 33.0 * DEG2RAD,
    walkThighSwingLiftRad: 6.5 * DEG2RAD,
    walkKneeStrikeExtendRad: 14.0 * DEG2RAD,
    walkKneeWeightDipRad: 11.0 * DEG2RAD,
    walkKneePushExtendRad: 21.0 * DEG2RAD,
    walkKneeSwingFoldRad: 28.0 * DEG2RAD,

    // 跑步腿部曲線（大步邁開、高抬膝、強力後蹬）
    runThighFrontReachRad: 38.0 * DEG2RAD,
    runThighPushBackRad: 66.0 * DEG2RAD,
    runThighSwingLiftRad: 18.0 * DEG2RAD,
    runKneeStrikeExtendRad: 10.0 * DEG2RAD,
    runKneeWeightDipRad: 16.0 * DEG2RAD,
    runKneePushExtendRad: 33.0 * DEG2RAD,
    runKneeSwingFoldRad: 60.0 * DEG2RAD,

    // 走路與跑步骨盆律動
    walkPelvisBobAmp: 0.020,
    walkPelvisSwayXAmp: 0.024,
    walkPelvisPushZAmp: 0.012,
    walkPelvisYawAmp: 0.072,
    walkPelvisRollAmp: 0.032,

    runPelvisBobAmp: 0.050,
    runPelvisSwayXAmp: 0.034,
    runPelvisPushZAmp: 0.048,
    runPelvisYawAmp: 0.165,
    runPelvisRollAmp: 0.068,

    // 走路持槍（端平向前／輕微向上）與跑步持槍（斜向下／低姿持槍）
    walkUpperPitchCompRad: 6.5 * DEG2RAD,      // 抵銷走路前傾，保持上身端平
    walkWeaponPitchUpRad: 5.5 * DEG2RAD,       // 武器端平或輕微上揚
    walkWeaponYawRad: 0.0,
    walkWeaponRollRad: 0.0,
    walkWeaponBobAmp: 0.010,

    runUpperPitchDropRad: -4.5 * DEG2RAD,      // 跑步時上身微壓
    runWeaponPitchDownRad: -22.0 * DEG2RAD,    // 武器明確下壓指向前下方
    runWeaponYawAcrossRad: 19.0 * DEG2RAD,     // 武器斜向胸前內側（斜向下低姿）
    runWeaponRollCantRad: 10.0 * DEG2RAD,      // 槍身自然內傾
    runWeaponDropY: -0.048,                    // 持槍高度略降
    runWeaponForwardZ: -0.025,                 // 微微向前壓低
    runWeaponSwingYawAmp: 0.065,               // 跑步步頻帶動的自然擺動
    runWeaponSwingPitchAmp: 0.042,
    runWeaponSwingRollAmp: 0.045,

    // =========================================================================
    // Gather-First 純橫向戰術併步（完全保留，未做任何改動）
    // =========================================================================
    crabMinLateralSpeed: 0.16,
    crabLateralToForwardRatio: 0.35,
    crabForwardSwingScale: 0.0,

    crabStrideMetersMin: 0.62,
    crabStrideMetersMax: 1.02,
    crabMinPhaseRate: 5.20,
    crabMaxPhaseRate: 13.80,

    crabMinMidlineClearanceRad: 0.5 * DEG2RAD,
    crabMinInterLegAngleRad: 4.5 * DEG2RAD,
    crabCloseGapMinDeg: 7.0,
    crabCloseGapMaxDeg: 9.0,
    crabLeadLiftMinRollRad: 0.8 * DEG2RAD,
    crabStanceSweepRateRad: 44.0 * DEG2RAD,
    crabMaxSingleLegRollRad: 36.5 * DEG2RAD,

    crabDirSwitchSpeedThreshold: 0.20,
    crabDirSwitchCooldownSec: 0.09,

    crabTrailGatherThighRad: 0.44,
    crabTrailGatherKneeRad: -0.72,
    crabTrailPlantThighRad: 0.12,
    crabTrailPlantKneeRad: -0.22,
    crabTrailPushThighRad: -0.18,
    crabTrailPushKneeRad: 0.28,

    crabLeadStepOutThighRad: 0.48,
    crabLeadStepOutKneeRad: -0.68,
    crabLeadPlantThighRad: 0.14,
    crabLeadPlantKneeRad: -0.24,
    crabLeadStanceDriveKneeRad: 0.10,

    crabHipTurnYRad: 0.14,
    crabPelvisYawMaxRad: 0.18,
    crabPelvisStepYawAmp: 0.055,
    crabUpperCounterYawRatio: 0.97,

    crabBaseStanceDropY: -0.072,
    crabGeoSpanDropAmp: 0.058,
    crabPelvisPlantDropAmp: 0.036,
    crabTransferDipAmp: 0.024,
    crabPelvisSwayAmp: 0.092,
    crabPelvisRollAmp: 0.046,
    crabAccelBankAmp: 0.042,
    crabPelvisLeanExtraRad: -4.8 * DEG2RAD,

    thighBaseRad: 48.0 * DEG2RAD,
    thighMoveBiasRad: 4.0 * DEG2RAD,
    thighPushBackRad: 86.0 * DEG2RAD,
    thighSwingAmpRad: 36.0 * DEG2RAD,

    kneeAngleRad: -44.0 * DEG2RAD,
    kneePushExtendRad: 42.0 * DEG2RAD,
    kneeSwingAddRad: -38.0 * DEG2RAD,

    ankleBaseRad: 42.0 * DEG2RAD,
    crouchHipDelta: 8.0 * DEG2RAD,
    crouchKneeDelta: -4.0 * DEG2RAD,
    crouchAnkleDelta: -3.0 * DEG2RAD,

    fireKickImpulse: 0.10,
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

  function randRange(min, max) {
    return min + Math.random() * (max - min);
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

  function snappyStep01(t) {
    const x = clampNum(t, 0.0, 1.0);
    if (x <= 0.0) return 0.0;
    if (x >= 1.0) return 1.0;
    const warped = Math.pow(x, 0.66);
    return warped * warped * (3.0 - 2.0 * warped);
  }

  function snappyLift01(t) {
    const x = clampNum(t, 0.0, 1.0);
    if (x <= 0.0 || x >= 1.0) return 0.0;
    const s = Math.sin(Math.pow(x, 0.76) * Math.PI);
    return Math.pow(Math.max(0.0, s), 0.72);
  }

  function snappyImpact01(t) {
    const x = clampNum(t, 0.0, 1.0);
    if (x <= 0.0 || x >= 1.0) return 0.0;
    return Math.sin(Math.pow(x, 0.52) * Math.PI);
  }

  function createHumanCrabStepVariation() {
    return {
      closeGapDeg: randRange(IK_CONFIG.crabCloseGapMinDeg, IK_CONFIG.crabCloseGapMaxDeg),
      strideScale: randRange(0.95, 1.07),
      liftScale: randRange(0.93, 1.10),
      tempoScale: randRange(0.95, 1.06),
      holdOffset: randRange(-0.012, 0.012)
    };
  }

  /**
   * 走路與跑步分離步頻推進器：
   * 走路沉穩自然，跑步輕快具衝刺感。
   */
  function computeForwardStepDelta(st, dt, loc) {
    if (!st || !loc || !loc.isMoving || loc.isCrab || st.moveBlend <= 0.01) {
      return 0.0;
    }

    const speedNorm = clampNum(loc.speed / 3.0, 0.45, 1.65);
    const walkCadence = IK_CONFIG.walkCadenceBase + speedNorm * IK_CONFIG.walkCadenceSpeedGain;
    const runCadence = IK_CONFIG.runCadenceBase + speedNorm * IK_CONFIG.runCadenceSpeedGain;
    let cadence = lerpNum(walkCadence, runCadence, st.runBlend);

    if (loc.isBackward) {
      cadence *= IK_CONFIG.backwardCadenceMult;
    } else if (loc.isCrouching) {
      cadence *= IK_CONFIG.crouchCadenceMult;
    }

    const briskEntryFactor = 0.94 + 0.06 * st.moveBlend;
    return cadence * dt * briskEntryFactor;
  }

  /**
   * 走路／跑步連續無跳變步態解算（C0 連續）：
   * - runBlend = 0：自然戰術走路（56% 支撐佔空比、雙腳承重、柔和步幅）
   * - runBlend = 1：戰術衝刺跑步（42% 支撐佔空比、大步邁開、高折膝收腿）
   */
  function sampleNaturalForwardLeg(phase, runBlend, strideScale) {
    const twoPi = Math.PI * 2.0;
    const u = (((phase / twoPi) % 1.0) + 1.0) % 1.0;

    const r = clampNum(runBlend, 0.0, 1.0);
    const scale = clampNum(strideScale, 0.65, 1.20);
    const stanceDuty = lerpNum(IK_CONFIG.walkStanceDuty, IK_CONFIG.runStanceDuty, r);

    const frontReach = lerpNum(IK_CONFIG.walkThighFrontReachRad, IK_CONFIG.runThighFrontReachRad, r) * scale;
    const pushBack = lerpNum(IK_CONFIG.walkThighPushBackRad, IK_CONFIG.runThighPushBackRad, r) * scale;
    const swingLift = lerpNum(IK_CONFIG.walkThighSwingLiftRad, IK_CONFIG.runThighSwingLiftRad, r) * scale;

    const strikeExtend = lerpNum(IK_CONFIG.walkKneeStrikeExtendRad, IK_CONFIG.runKneeStrikeExtendRad, r) * scale;
    const weightDip = lerpNum(IK_CONFIG.walkKneeWeightDipRad, IK_CONFIG.runKneeWeightDipRad, r) * scale;
    const pushExtend = lerpNum(IK_CONFIG.walkKneePushExtendRad, IK_CONFIG.runKneePushExtendRad, r) * scale;
    const swingFold = lerpNum(IK_CONFIG.walkKneeSwingFoldRad, IK_CONFIG.runKneeSwingFoldRad, r) * scale;

    let thighOffset = 0.0;
    let kneeOffset = 0.0;
    let isStance = false;
    let stanceT = 0.0;
    let swingT = 0.0;
    let heelImpact = 0.0;

    if (u < stanceDuty) {
      isStance = true;
      stanceT = u / Math.max(0.1, stanceDuty);

      // 線性主導的貼地掃腿，減少滑步感
      const sweepCurve = stanceT * 0.70 + smoothstep01(0.0, 1.0, stanceT) * 0.30;
      thighOffset = lerpNum(frontReach, -pushBack, sweepCurve);

      // 落地吸震微屈膝 -> 中段承重 -> 腳尖蹬地伸展
      const baseKneeSweep = lerpNum(strikeExtend, pushExtend, smoothstep01(0.0, 1.0, stanceT));
      const cushionWave = Math.sin(smoothstep01(0.0, 0.52, stanceT) * Math.PI);
      kneeOffset = baseKneeSweep - weightDip * cushionWave;

      if (stanceT < 0.25) {
        heelImpact = Math.sin((stanceT / 0.25) * Math.PI);
      }
    } else {
      isStance = false;
      swingT = (u - stanceDuty) / Math.max(0.1, 1.0 - stanceDuty);

      // 擺動腿加速前邁（跑步末段更果斷抬膝邁開）
      const swingCurve = Math.pow(smoothstep01(0.0, 1.0, swingT), lerpNum(0.95, 0.80, r));
      const kneeDriveArc = Math.sin(swingT * Math.PI) * smoothstep01(0.12, 0.85, swingT);
      thighOffset = lerpNum(-pushBack, frontReach, swingCurve) + swingLift * kneeDriveArc;

      // 擺腿中前段折膝收腿，落地前平順展膝迎向落點
      const baseKneeReturn = lerpNum(pushExtend, strikeExtend, smoothstep01(0.0, 1.0, swingT));
      const foldWave = Math.pow(Math.sin(Math.pow(swingT, 0.80) * Math.PI), 0.85);
      kneeOffset = baseKneeReturn - swingFold * foldWave;
    }

    return {
      isStance: isStance,
      stanceT: stanceT,
      swingT: swingT,
      heelImpact: heelImpact,
      thighOffset: thighOffset,
      kneeOffset: kneeOffset
    };
  }

  /**
   * 純橫向距離驅動相位推進器（完全保留，未改動）
   */
  function computeGroundedCrabPhaseDelta(st, dt, loc) {
    if (!st || !loc || !loc.isMoving) {
      return 0.0;
    }

    const absLat = Math.abs(loc.rightSpeed);
    if (absLat < 0.06) {
      return 0.0;
    }

    const speedT = clampNum((absLat - 0.35) / 2.40, 0.0, 1.0);
    const strideMeters = lerpNum(IK_CONFIG.crabStrideMetersMin, IK_CONFIG.crabStrideMetersMax, speedT)
      * (1.0 - 0.12 * st.crouchBlend);

    const tempoScale = st.crabStepVar ? st.crabStepVar.tempoScale : 1.0;
    const rawRate = (absLat / Math.max(0.55, strideMeters)) * Math.PI * 2.0 * tempoScale;
    const clampedRate = clampNum(rawRate, IK_CONFIG.crabMinPhaseRate, IK_CONFIG.crabMaxPhaseRate);
    return clampedRate * dt;
  }

  /**
   * Gather-First 純橫向戰術併步（完全保留，未改動）
   */
  function computeGatherFirstCrabCycle(
    crabPhase,
    rightDir,
    speedScale,
    crouchBlend,
    lateralAccel,
    baseThigh,
    baseKnee,
    stepVar
  ) {
    const twoPi = Math.PI * 2.0;
    const u = (((crabPhase / twoPi) % 1.0) + 1.0) % 1.0;
    const dir = rightDir >= 0.0 ? 1.0 : -1.0;

    const sv = stepVar || {
      closeGapDeg: 8.0,
      strideScale: 1.0,
      liftScale: 1.0,
      tempoScale: 1.0,
      holdOffset: 0.0
    };

    const amp = clampNum(speedScale, 0.88, 1.24) * (1.0 - 0.10 * crouchBlend);

    const GATHER_END = 0.28;
    const HOLD_END = clampNum(0.41 + sv.holdOffset, 0.395, 0.425);
    const STEPOUT_END = 0.70;

    const holdDur = HOLD_END - GATHER_END;
    const leadStanceDur = (1.0 - STEPOUT_END) + HOLD_END;
    const trailStanceDur = 1.0 - GATHER_END;

    const minClear = IK_CONFIG.crabMinMidlineClearanceRad;
    const closeGapRad = clampNum(sv.closeGapDeg, 7.0, 9.0) * DEG2RAD;
    const maxLeadAtGather = Math.max(minClear + 1.0 * DEG2RAD, closeGapRad - minClear);

    const rawSweepRate = IK_CONFIG.crabStanceSweepRateRad * amp * sv.strideScale;
    const maxRateByHold = (maxLeadAtGather - minClear) / Math.max(0.08, holdDur);
    const maxRateBySpan = (IK_CONFIG.crabMaxSingleLegRollRad - minClear)
      / Math.max(0.55, Math.max(leadStanceDur, trailStanceDur));
    const effectiveRate = clampNum(rawSweepRate, 26.0 * DEG2RAD, Math.min(maxRateByHold, maxRateBySpan));

    const holdDrift = effectiveRate * holdDur;
    const leadStepStart = Math.min(
      maxLeadAtGather - holdDrift,
      Math.max(minClear, IK_CONFIG.crabLeadLiftMinRollRad)
    );
    const leadAtGather = leadStepStart + holdDrift;
    const leadLand = leadStepStart + effectiveRate * leadStanceDur;
    const trailAtGather = leadAtGather - closeGapRad;
    const trailOuter = trailAtGather - effectiveRate * trailStanceDur;

    let trailDirRoll = trailAtGather;
    let trailLift = 0.0;
    let trailPlantImpact = 0.0;
    let trailPushActive = 0.0;
    let trailThighDelta = 0.0;
    let trailShinDelta = 0.0;
    let trailHipTwistExtra = 0.0;

    if (u < GATHER_END) {
      const swT = u / GATHER_END;
      const gatherT = snappyStep01(swT);
      trailDirRoll = lerpNum(trailOuter, trailAtGather, gatherT);
      trailLift = snappyLift01(swT) * sv.liftScale;

      const pushRelease = 1.0 - smoothstep01(0.0, 0.18, swT);
      trailPushActive = pushRelease;

      trailThighDelta = IK_CONFIG.crabTrailGatherThighRad * trailLift * amp
        + IK_CONFIG.crabTrailPushThighRad * pushRelease * amp;

      trailShinDelta = IK_CONFIG.crabTrailGatherKneeRad * trailLift * amp
        + IK_CONFIG.crabTrailPushKneeRad * pushRelease * amp;

      trailHipTwistExtra = dir * lerpNum(0.06, 0.0, gatherT) * amp;
    } else {
      const trailStanceU = u - GATHER_END;
      const stT = clampNum(trailStanceU / trailStanceDur, 0.0, 1.0);
      trailDirRoll = trailAtGather - effectiveRate * trailStanceU;

      const plantEndT = clampNum((holdDur * 0.92) / trailStanceDur, 0.14, 0.24);
      if (stT < plantEndT) {
        trailPlantImpact = snappyImpact01(stT / plantEndT);
      }

      const pushStartT = clampNum((holdDur * 0.82) / trailStanceDur, 0.13, 0.22);
      trailPushActive = snappyStep01((stT - pushStartT) / Math.max(0.08, 0.88 - pushStartT));

      trailThighDelta = IK_CONFIG.crabTrailPlantThighRad * trailPlantImpact * amp
        + IK_CONFIG.crabTrailPushThighRad * trailPushActive * amp;

      trailShinDelta = IK_CONFIG.crabTrailPlantKneeRad * trailPlantImpact * amp
        + IK_CONFIG.crabTrailPushKneeRad * trailPushActive * amp;

      trailHipTwistExtra = dir * 0.06 * trailPushActive * amp;
    }

    let leadDirRoll = leadLand;
    let leadLift = 0.0;
    let leadPlantImpact = 0.0;
    let leadThighDelta = 0.0;
    let leadShinDelta = 0.0;
    let leadHipTwistExtra = 0.0;

    if (u >= HOLD_END && u < STEPOUT_END) {
      const swT = (u - HOLD_END) / (STEPOUT_END - HOLD_END);
      const reachT = snappyStep01(swT);
      leadDirRoll = lerpNum(leadStepStart, leadLand, reachT);
      leadLift = snappyLift01(swT) * sv.liftScale;

      const reachSnap = smoothstep01(0.50, 0.82, swT) * (1.0 - smoothstep01(0.84, 1.0, swT));

      leadThighDelta = IK_CONFIG.crabLeadStepOutThighRad * leadLift * amp;
      leadShinDelta = IK_CONFIG.crabLeadStepOutKneeRad * leadLift * amp
        + 0.14 * reachSnap * amp;

      leadHipTwistExtra = -dir * 0.08 * reachT * amp;
    } else {
      const leadStanceU = u >= STEPOUT_END ? (u - STEPOUT_END) : (u + (1.0 - STEPOUT_END));
      const stT = clampNum(leadStanceU / leadStanceDur, 0.0, 1.0);
      leadDirRoll = leadLand - effectiveRate * leadStanceU;

      if (stT < 0.24) {
        leadPlantImpact = snappyImpact01(stT / 0.24);
      }

      const supportArc = Math.sin(smoothstep01(0.18, 0.96, stT) * Math.PI);

      leadThighDelta = IK_CONFIG.crabLeadPlantThighRad * leadPlantImpact * amp
        - 0.06 * supportArc * amp;

      leadShinDelta = IK_CONFIG.crabLeadPlantKneeRad * leadPlantImpact * amp
        + IK_CONFIG.crabLeadStanceDriveKneeRad * supportArc * amp;

      leadHipTwistExtra = -dir * lerpNum(0.08, 0.0, stT) * amp;
    }

    const baseHipTurnY = -dir * IK_CONFIG.crabHipTurnYRad * amp;

    const leadMotion = {
      targetRollZ: dir * leadDirRoll,
      thighRotX: baseThigh + leadThighDelta,
      shinRotX: baseKnee + leadShinDelta,
      hipTwistDeltaY: baseHipTurnY + leadHipTwistExtra
    };

    const trailMotion = {
      targetRollZ: dir * trailDirRoll,
      thighRotX: baseThigh + trailThighDelta,
      shinRotX: baseKnee + trailShinDelta,
      hipTwistDeltaY: baseHipTurnY + trailHipTwistExtra
    };

    const leftLeg = dir > 0.0 ? trailMotion : leadMotion;
    const rightLeg = dir > 0.0 ? leadMotion : trailMotion;

    leftLeg.targetRollZ = Math.min(-minClear, leftLeg.targetRollZ);
    rightLeg.targetRollZ = Math.max(minClear, rightLeg.targetRollZ);

    const minInterAngle = IK_CONFIG.crabMinInterLegAngleRad;
    const currentInterAngle = rightLeg.targetRollZ - leftLeg.targetRollZ;
    if (currentInterAngle < minInterAngle) {
      const pad = (minInterAngle - currentInterAngle) * 0.5;
      leftLeg.targetRollZ -= pad;
      rightLeg.targetRollZ += pad;
    }

    const legSpan = Math.abs(rightLeg.targetRollZ - leftLeg.targetRollZ);
    const geoSpanDrop = -IK_CONFIG.crabGeoSpanDropAmp * smoothstep01(0.14, 0.95, legSpan);

    const impactDrop = -IK_CONFIG.crabPelvisPlantDropAmp * (leadPlantImpact * 0.90 + trailPlantImpact) * amp;
    const transferDip = -IK_CONFIG.crabTransferDipAmp * trailPlantImpact * amp;
    const pelvisBobY = IK_CONFIG.crabBaseStanceDropY + geoSpanDrop + impactDrop + transferDip;

    let weightOnLead = 1.0;
    const transferStart = GATHER_END - 0.015;
    const transferEnd = HOLD_END - 0.015;
    const returnStart = STEPOUT_END - 0.015;
    const returnEnd = 0.85;

    if (u < transferStart) {
      weightOnLead = 1.0;
    } else if (u < transferEnd) {
      weightOnLead = lerpNum(1.0, -0.88, snappyStep01((u - transferStart) / Math.max(0.01, transferEnd - transferStart)));
    } else if (u < returnStart) {
      weightOnLead = -0.88;
    } else if (u < returnEnd) {
      weightOnLead = lerpNum(-0.88, 1.0, snappyStep01((u - returnStart) / Math.max(0.01, returnEnd - returnStart)));
    } else {
      weightOnLead = 1.0;
    }

    const pelvisSwayX = dir * IK_CONFIG.crabPelvisSwayAmp * weightOnLead * amp;

    const accelBank = clampNum(-lateralAccel * 0.009, -IK_CONFIG.crabAccelBankAmp, IK_CONFIG.crabAccelBankAmp);
    const gaitRoll = -dir * IK_CONFIG.crabPelvisRollAmp
      * (trailPushActive * 0.55 - leadPlantImpact * 0.60 + trailPlantImpact * 0.45)
      * amp;
    const pelvisRollZ = gaitRoll + accelBank;

    const pelvisYawDelta = -dir * IK_CONFIG.crabPelvisStepYawAmp
      * (trailPushActive * 0.60 - trailLift * 0.35 - leadPlantImpact * 0.35)
      * amp;

    const pelvisPushZ = 0.0;

    return {
      left: leftLeg,
      right: rightLeg,
      pelvisSwayX: pelvisSwayX,
      pelvisBobY: pelvisBobY,
      pelvisRollZ: pelvisRollZ,
      pelvisYawDelta: pelvisYawDelta,
      pelvisPushZ: pelvisPushZ
    };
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

  function resolveUpperBodyPivot(soldier) {
    if (!soldier) return null;
    return soldier.upperBodyPivot
      || soldier.torsoPivot
      || soldier.chestPivot
      || soldier.spinePivot
      || soldier.upperBodyGroup
      || soldier.torsoGroup
      || soldier.chestGroup
      || null;
  }

  function captureNodeRestPose(node) {
    if (!node || !node.rotation || !node.position) return null;
    return {
      node: node,
      rotX: node.rotation.x,
      rotY: node.rotation.y,
      rotZ: node.rotation.z,
      posX: node.position.x,
      posY: node.position.y,
      posZ: node.position.z
    };
  }

  /**
   * 偵測士兵的武器與手臂骨骼節點（僅於首次綁定並快取初始姿勢），
   * 以增量偏移驅動「走路端平／微仰」與「跑步斜向下低姿持槍」。
   */
  function resolveWeaponAndArmRig(soldier, st) {
    if (!soldier || !st) return null;
    if (st.weaponRigResolved) return st.weaponRig;
    st.weaponRigResolved = true;

    let weaponNode = soldier.weaponPivot
      || soldier.gunPivot
      || soldier.riflePivot
      || soldier.weaponRig
      || soldier.weaponMount
      || soldier.weaponGroup
      || soldier.gunGroup
      || soldier.rifleGroup
      || soldier.weaponMesh
      || soldier.gunMesh
      || soldier.weapon
      || soldier.gun
      || soldier.rifle
      || null;

    let armsPivot = soldier.armsPivot
      || soldier.armsGroup
      || soldier.upperArmsGroup
      || soldier.weaponArmsPivot
      || null;

    let rightArmNode = soldier.rightArmPivot
      || soldier.rightShoulderPivot
      || soldier.rightArmGroup
      || soldier.rightArm
      || null;

    let leftArmNode = soldier.leftArmPivot
      || soldier.leftShoulderPivot
      || soldier.leftArmGroup
      || soldier.leftArm
      || null;

    const searchRoot = resolveUpperBodyPivot(soldier) || soldier.bodyPivot || soldier.rootGroup;
    if (searchRoot && typeof searchRoot.traverse === 'function' && (!weaponNode || (!armsPivot && !rightArmNode && !leftArmNode))) {
      searchRoot.traverse((obj) => {
        if (!obj || obj === searchRoot || typeof obj.name !== 'string' || !obj.name) return;
        const n = obj.name.toLowerCase();
        if (n.indexOf('leg') !== -1 || n.indexOf('thigh') !== -1 || n.indexOf('shin') !== -1 || n.indexOf('knee') !== -1 || n.indexOf('foot') !== -1) {
          return;
        }
        if (!weaponNode && (n.indexOf('weapon') !== -1 || n.indexOf('rifle') !== -1 || n.indexOf('gun') !== -1 || n.indexOf('m4') !== -1 || n.indexOf('ak') !== -1)) {
          weaponNode = obj;
        } else if (!armsPivot && (n === 'arms' || n.indexOf('armspivot') !== -1 || n.indexOf('armsgroup') !== -1)) {
          armsPivot = obj;
        } else if (!rightArmNode && (n.indexOf('rightarm') !== -1 || n.indexOf('right_arm') !== -1 || n.indexOf('r_arm') !== -1 || n.indexOf('rightshoulder') !== -1)) {
          rightArmNode = obj;
        } else if (!leftArmNode && (n.indexOf('leftarm') !== -1 || n.indexOf('left_arm') !== -1 || n.indexOf('l_arm') !== -1 || n.indexOf('leftshoulder') !== -1)) {
          leftArmNode = obj;
        }
      });
    }

    // 避免父子重複疊加偏移
    const isDescendant = (child, ancestor) => {
      if (!child || !ancestor) return false;
      let cur = child.parent;
      while (cur) {
        if (cur === ancestor) return true;
        cur = cur.parent;
      }
      return false;
    };

    const rig = {
      weapon: captureNodeRestPose(weaponNode),
      arms: captureNodeRestPose(armsPivot),
      rightArm: captureNodeRestPose(rightArmNode),
      leftArm: captureNodeRestPose(leftArmNode),
      weaponInsideArms: Boolean(weaponNode && (isDescendant(weaponNode, armsPivot) || isDescendant(weaponNode, rightArmNode))),
      armsInsideArmsPivot: Boolean(armsPivot && (isDescendant(rightArmNode, armsPivot) || isDescendant(leftArmNode, armsPivot)))
    };

    st.weaponRig = rig;
    return rig;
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
        const initVar = createHumanCrabStepVariation();
        st = {
          phase: Math.random() * Math.PI * 2.0,
          crabPhase: 0.0,
          crabCycleIndex: 0,
          crabDir: 1.0,
          crabDirCooldown: 0.0,
          crabStepVar: Object.assign({}, initVar),
          crabStepVarTarget: Object.assign({}, initVar),
          wasCrabbing: false,
          prevRightSpeed: 0.0,
          smoothedLateralAccel: 0.0,
          idleBreathPhase: Math.random() * Math.PI * 2.0,
          moveBlend: 0.0,
          runBlend: 0.0,
          crouchBlend: 0.0,
          slideBlend: 0.0,
          forwardBlend: 0.0,
          backwardBlend: 0.0,
          crabBlend: 0.0,
          appliedPelvisYaw: 0.0,
          appliedPelvisRoll: 0.0,
          weaponRigResolved: false,
          weaponRig: null,
          fireKick: 0.0,
          flinchPitch: 0.0,
          flinchYaw: 0.0,
          flinchRoll: 0.0
        };
        this._states.set(id, st);
      }
      return st;
    }

    triggerEnemyFireKick(soldierId, intensity) {
      if (!soldierId) return;
      const st = this._getState(soldierId);
      const mag = clampNum(typeof intensity === 'number' ? intensity : 1.0, 0.3, 1.6);
      st.fireKick = clampNum(st.fireKick + IK_CONFIG.fireKickImpulse * mag, 0.0, 0.22);
    }

    triggerHitFlinch(soldierId, intensity, dirSign) {
      if (!soldierId) return;
      const st = this._getState(soldierId);
      const mag = clampNum(typeof intensity === 'number' ? intensity : 0.65, 0.15, 1.25);
      const side = typeof dirSign === 'number' ? clampNum(dirSign, -1.0, 1.0) : 0.0;

      st.flinchPitch = clampNum(st.flinchPitch + IK_CONFIG.flinchPitchCap * mag, -IK_CONFIG.flinchPitchCap, IK_CONFIG.flinchPitchCap);
      st.flinchYaw = clampNum(st.flinchYaw + side * IK_CONFIG.flinchYawCap * mag, -IK_CONFIG.flinchYawCap, IK_CONFIG.flinchYawCap);
      st.flinchRoll = clampNum(st.flinchRoll - side * IK_CONFIG.flinchRollCap * mag, -IK_CONFIG.flinchRollCap, IK_CONFIG.flinchRollCap);
    }

    triggerEnemyHitFlinch(soldierId, dirSign) {
      this.triggerHitFlinch(soldierId, 0.72, typeof dirSign === 'number' ? dirSign : 0.0);
    }

    _classifyLocomotion(soldier, ctx) {
      const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
      const vx = vel && typeof vel.x === 'number' ? vel.x : 0.0;
      const vz = vel && typeof vel.z === 'number' ? vel.z : 0.0;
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

      if (typeof ctx.forwardSpeed === 'number' && typeof ctx.rightSpeed === 'number'
        && (Math.abs(ctx.forwardSpeed) > 0.02 || Math.abs(ctx.rightSpeed) > 0.02)) {
        forwardSpeed = ctx.forwardSpeed;
        rightSpeed = ctx.rightSpeed;
      } else if (horizSpeed > 0.05) {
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

      const isMoving = speed > 0.08 || isSliding;
      const absRight = Math.abs(rightSpeed);
      const absForward = Math.abs(forwardSpeed);

      const explicitStrafe = Boolean(ctx.isStrafing || soldier.isStrafing || ctx.isCrab) && absRight >= 0.12;
      const hasEnoughLateral = absRight >= IK_CONFIG.crabMinLateralSpeed;
      const lateralRatioOk = absForward < 1e-4
        ? hasEnoughLateral
        : absRight >= absForward * IK_CONFIG.crabLateralToForwardRatio;

      const isCrab = isMoving && (explicitStrafe || (hasEnoughLateral && lateralRatioOk));

      let crabWeight = 0.0;
      if (isCrab) {
        crabWeight = 1.0;
        forwardSpeed = 0.0;
      }

      const isForward = isMoving && !isCrab;
      const isBackward = false;

      // 判定走路 vs 跑步權重（蹲姿、滑鏟、橫移或顯式走路時不進入跑步）
      let runWeight = 0.0;
      if (isForward && !isCrouching && !isSliding) {
        const explicitRun = Boolean(ctx.isSprinting || soldier.isSprinting || ctx.isRunning || soldier.isRunning);
        const explicitWalk = Boolean(ctx.isWalking || soldier.isWalking);
        if (explicitRun && !explicitWalk) {
          runWeight = 1.0;
        } else if (explicitWalk && !explicitRun) {
          runWeight = 0.0;
        } else {
          runWeight = smoothstep01(IK_CONFIG.walkToRunStartSpeed, IK_CONFIG.walkToRunEndSpeed, speed);
        }
      }

      return {
        vx: vx,
        vz: vz,
        speed: isCrab ? absRight : speed,
        forwardSpeed: forwardSpeed,
        rightSpeed: rightSpeed,
        isMoving: isMoving,
        isForward: isForward,
        isBackward: isBackward,
        isCrab: isCrab,
        crabWeight: crabWeight,
        runWeight: runWeight,
        isCrouching: isCrouching,
        isSliding: isSliding
      };
    }

    _stepInertia(st, dt) {
      const safeDt = Math.max(0.006, dt);
      const flinchExp = Math.exp(-IK_CONFIG.flinchDecay * safeDt);
      const kickExp = Math.exp(-IK_CONFIG.fireKickDecay * safeDt);
      st.flinchPitch *= flinchExp;
      st.flinchYaw *= flinchExp;
      st.flinchRoll *= flinchExp;
      st.fireKick *= kickExp;
    }

    _stepPelvisAndLegs(THREE, soldier, st, dt, loc) {
      const blendAlpha = expAlpha(16.0, dt);
      const runAlpha = expAlpha(10.5, dt);
      const fastAlpha = expAlpha(30.0, dt);
      const crabBlendAlpha = expAlpha(32.0, dt);

      st.moveBlend = lerpNum(st.moveBlend, loc.isMoving ? 1.0 : 0.0, blendAlpha);
      st.runBlend = lerpNum(st.runBlend, loc.runWeight, runAlpha);
      st.crouchBlend = lerpNum(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, blendAlpha);
      st.slideBlend = lerpNum(st.slideBlend, loc.isSliding ? 1.0 : 0.0, fastAlpha);
      st.forwardBlend = lerpNum(st.forwardBlend, loc.isForward ? 1.0 : 0.0, fastAlpha);
      st.backwardBlend = lerpNum(st.backwardBlend, loc.isBackward ? 1.0 : 0.0, blendAlpha);
      st.crabBlend = lerpNum(st.crabBlend, loc.crabWeight, crabBlendAlpha);

      // 橫向加速度追蹤（橫向移動專用，完全保留）
      const rawLateralAccel = clampNum((loc.rightSpeed - st.prevRightSpeed) / Math.max(0.008, dt), -16.0, 16.0);
      st.smoothedLateralAccel = lerpNum(st.smoothedLateralAccel, rawLateralAccel, expAlpha(14.0, dt));
      st.prevRightSpeed = loc.rightSpeed;

      // 橫向方向切換防抖（完全保留）
      st.crabDirCooldown = Math.max(0.0, st.crabDirCooldown - dt);
      const absRightSpeed = Math.abs(loc.rightSpeed);
      if (absRightSpeed > 0.12) {
        const newDir = loc.rightSpeed >= 0.0 ? 1.0 : -1.0;
        const enteringCrab = loc.isCrab && !st.wasCrabbing && st.crabBlend < 0.35;
        const confirmedFlip = newDir !== st.crabDir
          && absRightSpeed >= IK_CONFIG.crabDirSwitchSpeedThreshold
          && st.crabDirCooldown <= 0.0;

        if (enteringCrab || confirmedFlip) {
          st.crabDir = newDir;
          st.crabPhase = 0.0;
          st.crabCycleIndex = 0;
          st.crabDirCooldown = IK_CONFIG.crabDirSwitchCooldownSec;
          const freshVar = createHumanCrabStepVariation();
          st.crabStepVarTarget = freshVar;
          if (enteringCrab) {
            st.crabStepVar = Object.assign({}, freshVar);
          }
        }
      }
      st.wasCrabbing = loc.isCrab;

      st.idleBreathPhase += dt * 1.4;
      const idleWave = Math.sin(st.idleBreathPhase) * (1.0 - 0.7 * st.moveBlend);

      // 橫移期間凍結前進相位，走路／跑步則推進自然步態相位
      if (!loc.isCrab) {
        st.phase += computeForwardStepDelta(st, dt, loc);
      }
      if (st.crabBlend > 0.01 && loc.isMoving) {
        st.crabPhase += computeGroundedCrabPhaseDelta(st, dt, loc);
        const newCycleIdx = Math.floor(st.crabPhase / (Math.PI * 2.0));
        if (newCycleIdx !== st.crabCycleIndex) {
          st.crabCycleIndex = newCycleIdx;
          st.crabStepVarTarget = createHumanCrabStepVariation();
        }
      }

      const varAlpha = expAlpha(7.5, dt);
      st.crabStepVar.closeGapDeg = lerpNum(st.crabStepVar.closeGapDeg, st.crabStepVarTarget.closeGapDeg, varAlpha);
      st.crabStepVar.strideScale = lerpNum(st.crabStepVar.strideScale, st.crabStepVarTarget.strideScale, varAlpha);
      st.crabStepVar.liftScale = lerpNum(st.crabStepVar.liftScale, st.crabStepVarTarget.liftScale, varAlpha);
      st.crabStepVar.tempoScale = lerpNum(st.crabStepVar.tempoScale, st.crabStepVarTarget.tempoScale, varAlpha);
      st.crabStepVar.holdOffset = lerpNum(st.crabStepVar.holdOffset, st.crabStepVarTarget.holdOffset, varAlpha);

      // 走路／跑步自然步態取樣
      const forwardStrideScale = clampNum(
        lerpNum(0.84, 1.08, clampNum(loc.speed / 3.4, 0.0, 1.0)) * (1.0 - 0.14 * st.crouchBlend),
        0.72,
        1.14
      );
      const leftForward = sampleNaturalForwardLeg(st.phase, st.runBlend, forwardStrideScale);
      const rightForward = sampleNaturalForwardLeg(st.phase + Math.PI, st.runBlend, forwardStrideScale);

      // 骨盆高度與律動（走路平穩、跑步有力、橫移維持原樣）
      const forwardBasePelvisY = lerpNum(IK_CONFIG.walkBasePelvisY, IK_CONFIG.runBasePelvisY, st.runBlend);
      const idleOrForwardPelvisY = lerpNum(IK_CONFIG.baseLowPelvisY * 0.55, forwardBasePelvisY, st.moveBlend);
      const lowStanceDrop = lerpNum(idleOrForwardPelvisY, IK_CONFIG.baseLowPelvisY, st.crabBlend)
        * (1.0 - 0.35 * st.crouchBlend);
      const crouchDrop = IK_CONFIG.crouchPelvisY * st.crouchBlend;
      const slideDrop = IK_CONFIG.slidePelvisY * st.slideBlend;

      const forwardAmp = st.moveBlend * st.forwardBlend;
      const bobScale = (1.0 - 0.45 * st.crouchBlend) * forwardAmp;
      const doubleWave = Math.abs(Math.sin(st.phase));
      const heelDip = (leftForward.heelImpact + rightForward.heelImpact) * 0.5;

      const curBobAmp = lerpNum(IK_CONFIG.walkPelvisBobAmp, IK_CONFIG.runPelvisBobAmp, st.runBlend);
      const curSwayAmp = lerpNum(IK_CONFIG.walkPelvisSwayXAmp, IK_CONFIG.runPelvisSwayXAmp, st.runBlend);
      const curPushZAmp = lerpNum(IK_CONFIG.walkPelvisPushZAmp, IK_CONFIG.runPelvisPushZAmp, st.runBlend);
      const curYawAmp = lerpNum(IK_CONFIG.walkPelvisYawAmp, IK_CONFIG.runPelvisYawAmp, st.runBlend);
      const curRollAmp = lerpNum(IK_CONFIG.walkPelvisRollAmp, IK_CONFIG.runPelvisRollAmp, st.runBlend);

      let pelvisBobY = (doubleWave * curBobAmp - heelDip * curBobAmp * 0.38) * bobScale;
      let pelvisSwayX = -Math.sin(st.phase) * curSwayAmp * forwardAmp;
      let pelvisPushZ = -doubleWave * curPushZAmp * forwardAmp * (1.0 - st.crabBlend);
      let pelvisYaw = -Math.sin(st.phase) * curYawAmp * forwardAmp * (1.0 - st.crabBlend);
      let pelvisRoll = Math.cos(st.phase) * curRollAmp * forwardAmp;

      const legAlpha = expAlpha(lerpNum(22.0, 56.0, st.crabBlend), dt);

      // 橫移專用基準（嚴格維持原本數值，零改動）
      const crabBaseThigh = IK_CONFIG.thighBaseRad
        + IK_CONFIG.thighMoveBiasRad * st.moveBlend
        + IK_CONFIG.crouchHipDelta * st.crouchBlend;
      const crabBaseKnee = IK_CONFIG.kneeAngleRad + IK_CONFIG.crouchKneeDelta * st.crouchBlend;

      // 走路／跑步專用基準
      const moveBaseThigh = lerpNum(IK_CONFIG.walkBaseThighRad, IK_CONFIG.runBaseThighRad, st.runBlend);
      const moveBaseKnee = lerpNum(IK_CONFIG.walkBaseKneeRad, IK_CONFIG.runBaseKneeRad, st.runBlend);
      const forwardBaseThigh = lerpNum(IK_CONFIG.walkBaseThighRad, moveBaseThigh, st.moveBlend)
        + IK_CONFIG.crouchHipDelta * st.crouchBlend;
      const forwardBaseKnee = lerpNum(IK_CONFIG.walkBaseKneeRad, moveBaseKnee, st.moveBlend)
        + IK_CONFIG.crouchKneeDelta * st.crouchBlend;

      const forwardSpreadRad = lerpNum(IK_CONFIG.walkLegSpreadRad, IK_CONFIG.runLegSpreadRad, st.runBlend);
      const forwardTwistOutRad = lerpNum(IK_CONFIG.walkLegTwistOutRad, IK_CONFIG.runLegTwistOutRad, st.runBlend);

      // 純橫向 Gather-First 戰術併步解算（完全保留）
      const lateralSpeedScale = clampNum(0.88 + Math.abs(loc.rightSpeed) * 0.16, 0.88, 1.24);
      const crabCycle = st.crabBlend > 0.005
        ? computeGatherFirstCrabCycle(
            st.crabPhase,
            st.crabDir,
            lateralSpeedScale,
            st.crouchBlend,
            st.smoothedLateralAccel,
            crabBaseThigh,
            crabBaseKnee,
            st.crabStepVar
          )
        : null;

      if (crabCycle && st.crabBlend > 0.005) {
        pelvisSwayX = lerpNum(pelvisSwayX, crabCycle.pelvisSwayX, st.crabBlend);
        pelvisBobY = lerpNum(pelvisBobY, crabCycle.pelvisBobY, st.crabBlend);
        pelvisRoll = lerpNum(pelvisRoll, crabCycle.pelvisRollZ, st.crabBlend);
        pelvisPushZ = lerpNum(pelvisPushZ, crabCycle.pelvisPushZ, st.crabBlend);
      }

      const applySegmentedLeg = (legPivot, sidePrefix, fwdLeg, sideSign, crabLeg) => {
        if (!legPivot) return;
        const seg = ensureSegmentedLegRig(soldier, sidePrefix);

        let thighRotX = forwardBaseThigh + fwdLeg.thighOffset * forwardAmp;
        let shinRotX = forwardBaseKnee + fwdLeg.kneeOffset * forwardAmp;

        let spreadRollZ = sideSign * lerpNum(IK_CONFIG.walkLegSpreadRad, forwardSpreadRad, st.moveBlend);
        let outwardTwistY = -sideSign * lerpNum(IK_CONFIG.walkLegTwistOutRad, forwardTwistOutRad, st.moveBlend);

        if (st.crabBlend > 0.005 && crabLeg) {
          const crabBaseOutward = -sideSign * IK_CONFIG.legTwistOutRad;
          spreadRollZ = lerpNum(spreadRollZ, crabLeg.targetRollZ, st.crabBlend);
          thighRotX = lerpNum(thighRotX, crabLeg.thighRotX, st.crabBlend);
          shinRotX = lerpNum(shinRotX, crabLeg.shinRotX, st.crabBlend);
          outwardTwistY = lerpNum(outwardTwistY, crabBaseOutward + crabLeg.hipTwistDeltaY, st.crabBlend);
        }

        const minClear = IK_CONFIG.crabMinMidlineClearanceRad;
        if (st.crabBlend > 0.15) {
          if (sideSign > 0.0) spreadRollZ = Math.max(minClear, spreadRollZ);
          else spreadRollZ = Math.min(-minClear, spreadRollZ);
        }

        legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, legAlpha);
        legPivot.rotation.z = lerpNum(legPivot.rotation.z, clampNum(spreadRollZ, -0.78, 0.78), legAlpha);

        if (seg.thigh) {
          seg.thigh.rotation.x = lerpNum(seg.thigh.rotation.x, clampNum(thighRotX, -0.55, 1.85), legAlpha);
          seg.thigh.rotation.y = lerpNum(seg.thigh.rotation.y, clampNum(outwardTwistY, -0.58, 0.58), legAlpha);
        }
        if (seg.shin) {
          seg.shin.rotation.x = lerpNum(seg.shin.rotation.x, clampNum(shinRotX, -2.20, 0.08), legAlpha);
          seg.shin.rotation.y = lerpNum(seg.shin.rotation.y, outwardTwistY * 0.30, legAlpha);
        }
      };

      applySegmentedLeg(soldier.leftLegPivot, 'Left', leftForward, -1.0, crabCycle ? crabCycle.left : null);
      applySegmentedLeg(soldier.rightLegPivot, 'Right', rightForward, 1.0, crabCycle ? crabCycle.right : null);

      const hasUpperPivot = Boolean(resolveUpperBodyPivot(soldier));
      const maxPelvisYaw = hasUpperPivot ? IK_CONFIG.crabPelvisYawMaxRad : 0.085;
      const baseCrabYaw = st.crabBlend > 0.005
        ? clampNum(-loc.rightSpeed * 0.085, -maxPelvisYaw, maxPelvisYaw) * st.crabBlend
        : 0.0;
      const dynamicStepYaw = (crabCycle && st.crabBlend > 0.005)
        ? crabCycle.pelvisYawDelta * (hasUpperPivot ? 1.0 : 0.30) * st.crabBlend
        : 0.0;

      const crabRollDamp = hasUpperPivot ? 1.0 : lerpNum(1.0, 0.38, st.crabBlend);
      const finalPelvisYaw = pelvisYaw + baseCrabYaw + dynamicStepYaw;
      const finalPelvisRoll = pelvisRoll * crabRollDamp + st.flinchRoll * 0.25;

      st.appliedPelvisYaw = finalPelvisYaw;
      st.appliedPelvisRoll = finalPelvisRoll;

      if (soldier.bodyPivot) {
        const targetBodyY = clampNum(lowStanceDrop + crouchDrop + slideDrop + pelvisBobY, -0.42, 0.05);

        // 走路輕微前傾 -> 跑步明顯前傾；橫移時精準沿用原始橫移前傾角
        const forwardMoveLean = lerpNum(IK_CONFIG.walkTorsoLeanRad, IK_CONFIG.runTorsoLeanRad, st.runBlend);
        const walkRunLeanX = lerpNum(IK_CONFIG.idleTorsoLeanRad, forwardMoveLean, st.moveBlend);
        const crabOrigLeanX = IK_CONFIG.torsoForwardLeanBaseRad
          + IK_CONFIG.torsoForwardLeanMoveRad * st.moveBlend
          + IK_CONFIG.crabPelvisLeanExtraRad;

        const targetLeanX = lerpNum(walkRunLeanX, crabOrigLeanX, st.crabBlend)
          + st.flinchPitch * 0.25
          + (hasUpperPivot ? 0.0 : st.fireKick * 0.35);

        const bodyPosAlpha = expAlpha(lerpNum(18.0, 38.0, st.crabBlend), dt);
        const bodyRotAlpha = expAlpha(lerpNum(15.0, 30.0, st.crabBlend), dt);

        soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, pelvisSwayX + idleWave * 0.002, bodyPosAlpha);
        soldier.bodyPivot.position.y = lerpNum(soldier.bodyPivot.position.y, targetBodyY, bodyPosAlpha);
        soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, pelvisPushZ, bodyPosAlpha);

        soldier.bodyPivot.rotation.x = lerpNum(soldier.bodyPivot.rotation.x, clampNum(targetLeanX, -0.52, 0.22), bodyRotAlpha);
        soldier.bodyPivot.rotation.y = lerpNum(soldier.bodyPivot.rotation.y, finalPelvisYaw, bodyRotAlpha);
        soldier.bodyPivot.rotation.z = lerpNum(soldier.bodyPivot.rotation.z, finalPelvisRoll, bodyRotAlpha);
      }
    }

    /**
     * 上下半身解耦與持槍姿態：
     * - 橫移時 100% 維持原本鎖穩瞄準線
     * - 走路時上身抵銷前傾、武器端平向前或微仰
     * - 跑步時武器斜向下低姿持槍（開火時自動平滑抬槍）
     */
    _stepUpperBody(soldier, st, dt, ctx) {
      const upperPivot = resolveUpperBodyPivot(soldier);
      const rig = resolveWeaponAndArmRig(soldier, st);
      const hasWeaponOrArmRig = Boolean(rig && (rig.weapon || rig.arms || rig.rightArm || rig.leftArm));

      const nonCrab = 1.0 - st.crabBlend;
      const fireRaiseSuppress = clampNum(1.0 - st.fireKick * 7.5, 0.0, 1.0);
      const walkPostureWeight = st.moveBlend * (1.0 - st.runBlend) * nonCrab;
      const runCarryWeight = st.moveBlend * st.runBlend * nonCrab * fireRaiseSuppress;

      const phaseSin = Math.sin(st.phase);
      const phaseCos = Math.cos(st.phase);
      const phaseBounce = Math.abs(phaseSin);

      if (upperPivot) {
        const upperAlpha = expAlpha(32.0, dt);
        const hasTarget = ctx && ctx.hasTarget !== false;
        const counterScale = hasTarget ? IK_CONFIG.crabUpperCounterYawRatio : 0.55;

        const counterYaw = -st.appliedPelvisYaw * counterScale + st.flinchYaw * 0.55;
        const counterRoll = -st.appliedPelvisRoll * 0.90 + st.flinchRoll * 0.45;

        // 若模型沒有獨立武器／手臂骨骼，則由 upperPivot 適度承擔走路微仰／跑步低姿的視覺俯仰
        const fallbackWalkPitch = hasWeaponOrArmRig ? 0.0 : IK_CONFIG.walkWeaponPitchUpRad * 0.70;
        const fallbackRunPitch = hasWeaponOrArmRig ? 0.0 : IK_CONFIG.runWeaponPitchDownRad * 0.35;

        const posturePitch = (IK_CONFIG.walkUpperPitchCompRad + fallbackWalkPitch) * walkPostureWeight
          + (IK_CONFIG.runUpperPitchDropRad + fallbackRunPitch) * runCarryWeight;
        const postureYaw = (hasWeaponOrArmRig ? 0.04 : 0.14) * runCarryWeight
          + phaseSin * 0.032 * runCarryWeight;

        const recoilPitch = st.fireKick + st.flinchPitch * 0.65 + posturePitch;

        upperPivot.rotation.x = lerpNum(upperPivot.rotation.x, clampNum(recoilPitch, -0.35, 0.32), upperAlpha);
        upperPivot.rotation.y = lerpNum(upperPivot.rotation.y, clampNum(counterYaw + postureYaw, -0.48, 0.48), upperAlpha);
        upperPivot.rotation.z = lerpNum(upperPivot.rotation.z, clampNum(counterRoll, -0.25, 0.25), upperAlpha);
      }

      if (!hasWeaponOrArmRig) return;

      const weaponAlpha = expAlpha(18.0, dt);

      // 走路：端平向前或微仰（輕微呼吸步頻穩定微動）
      // 跑步：斜向下低姿持槍（槍口下壓、斜向內側、隨步頻自然律動）
      const targetWeaponPitch = IK_CONFIG.walkWeaponPitchUpRad * walkPostureWeight
        + Math.sin(st.phase * 2.0) * IK_CONFIG.walkWeaponBobAmp * walkPostureWeight
        + IK_CONFIG.runWeaponPitchDownRad * runCarryWeight
        - phaseBounce * IK_CONFIG.runWeaponSwingPitchAmp * runCarryWeight;

      const targetWeaponYaw = IK_CONFIG.walkWeaponYawRad * walkPostureWeight
        + IK_CONFIG.runWeaponYawAcrossRad * runCarryWeight
        + phaseSin * IK_CONFIG.runWeaponSwingYawAmp * runCarryWeight;

      const targetWeaponRoll = IK_CONFIG.walkWeaponRollRad * walkPostureWeight
        + IK_CONFIG.runWeaponRollCantRad * runCarryWeight
        + phaseCos * IK_CONFIG.runWeaponSwingRollAmp * runCarryWeight;

      const targetWeaponPosY = IK_CONFIG.runWeaponDropY * runCarryWeight
        - phaseBounce * 0.012 * runCarryWeight;
      const targetWeaponPosZ = IK_CONFIG.runWeaponForwardZ * runCarryWeight;

      const applyAdditivePose = (entry, rotScale, posScale, extraYaw, extraRoll) => {
        if (!entry || !entry.node) return;
        const n = entry.node;
        const rx = entry.rotX + targetWeaponPitch * rotScale;
        const ry = entry.rotY + targetWeaponYaw * rotScale + (extraYaw || 0.0);
        const rz = entry.rotZ + targetWeaponRoll * rotScale + (extraRoll || 0.0);

        n.rotation.x = lerpNum(n.rotation.x, rx, weaponAlpha);
        n.rotation.y = lerpNum(n.rotation.y, ry, weaponAlpha);
        n.rotation.z = lerpNum(n.rotation.z, rz, weaponAlpha);

        if (posScale > 0.0) {
          n.position.y = lerpNum(n.position.y, entry.posY + targetWeaponPosY * posScale, weaponAlpha);
          n.position.z = lerpNum(n.position.z, entry.posZ + targetWeaponPosZ * posScale, weaponAlpha);
        }
      };

      if (rig.arms) {
        applyAdditivePose(rig.arms, 1.0, 1.0, 0.0, 0.0);
        if (rig.weapon && !rig.weaponInsideArms) {
          applyAdditivePose(rig.weapon, 1.0, 1.0, 0.0, 0.0);
        }
      } else {
        if (rig.rightArm) {
          applyAdditivePose(rig.rightArm, 0.78, 0.35, 0.0, -0.05 * runCarryWeight);
        }
        if (rig.leftArm) {
          applyAdditivePose(rig.leftArm, 0.72, 0.35, 0.06 * runCarryWeight, 0.05 * runCarryWeight);
        }
        if (rig.weapon) {
          const wScale = rig.weaponInsideArms ? 0.35 : 1.0;
          const pScale = rig.weaponInsideArms ? 0.40 : 1.0;
          applyAdditivePose(rig.weapon, wScale, pScale, 0.0, 0.0);
        }
      }
    }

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
      for (let i = 0; i < this._unsubs.length; i++) {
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

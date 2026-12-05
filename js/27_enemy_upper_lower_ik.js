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
    // MW19 風格鎖地式戰術橫移（Tactical Grounded Strafe / Crab Shuffle）參數
    // =========================================================================
    crabMinLateralSpeed: 0.22,
    crabLateralToForwardRatio: 0.42,
    crabForwardSwingScale: 0.34,

    // 距離驅動步距（米/完整雙拍週期）：消除滑冰的核心，步頻嚴格綁定地面位移
    crabStrideMetersMin: 0.72,
    crabStrideMetersMax: 1.18,
    crabMinPhaseRate: 1.65,
    crabMaxPhaseRate: 16.5,

    // 防穿模硬鎖與寬站距基礎
    crabMinMidlineClearanceRad: 4.5 * DEG2RAD,
    crabLeadInnerRollRad: 0.11,                // 前導腳拉回終點（靠近中線但不交叉）
    crabLeadOuterRollRad: 0.50,                // 前導腳跨出落點（大步外跨抓地）
    crabTrailInnerRollRad: -0.09,              // 後隨腳併攏終點（靠近中線但不交叉）
    crabTrailOuterRollRad: -0.45,              // 後隨腳向反方向蹬直極限

    // 前導腳：快提、果斷下踩、落地吃重吸震、支撐拉回
    crabLeadLiftThighRad: 0.40,                // 前導腳擺動期提膝高度
    crabLeadLiftKneeRad: -0.56,                // 前導腳擺動期乾脆折小腿不拖地
    crabLeadPlantThighRad: 0.14,               // 前導腳踩實瞬間屈髖吸震
    crabLeadPlantKneeRad: -0.22,               // 前導腳踩實瞬間屈膝吸震
    crabLeadStanceDriveKneeRad: 0.12,          // 支撐期拉過身體時穩定撐起

    // 後隨腳：鎖地用力蹬直、離地極速併步、落地蓄力
    crabTrailPushThighRad: -0.24,              // 後隨腳蹬地時髖部後伸發力
    crabTrailPushKneeRad: 0.38,                // 後隨腳蹬地時膝蓋強力蹬直
    crabTrailGatherThighRad: 0.34,             // 後隨腳快收時提膝離地
    crabTrailGatherKneeRad: -0.48,             // 後隨腳快收時折膝收攏不拖地
    crabTrailPlantThighRad: 0.08,              // 後隨腳落回中線微屈蓄力
    crabTrailPlantKneeRad: -0.14,              // 後隨腳落回中線吸震蓄力

    // 半側身戰術錯步（Bladed Stance）與下盤朝向
    crabSagittalStaggerRad: 0.18,              // 前導腳略前、後隨腳略後，消除僵硬平面感
    crabHipTurnYRad: 0.28,                     // 雙腿與膝蓋順著橫移方向外旋對準腳尖
    crabPelvisYawMaxRad: 0.32,                 // 骨盆順向偏轉（半側身拉槍姿態）
    crabPelvisStepYawAmp: 0.075,               // 蹬地與拉步時的骨盆微扭轉發力感
    crabUpperCounterYawRatio: 0.90,            // 上半身反向補償死鎖瞄準線

    // 重心下壓、幾何高度補償與裝備重量感
    crabBaseStanceDropY: -0.048,               // 戰術橫移基礎壓低重心（Combat Squat）
    crabGeoSpanDropAmp: 0.046,                 // 兩腳大張開時的物理幾何下沉，避免腿開人飄
    crabPelvisPlantDropAmp: 0.034,             // 踩地瞬間短促下沉吸震（裝備重量頓點）
    crabPelvisLiftAmp: 0.014,                  // 單腿撐過中點時的微幅抬升
    crabPelvisSwayAmp: 0.085,                  // 重心明確壓在當下支撐腳上
    crabPelvisRollAmp: 0.068,                  // 蹬地/壓重心時的骨盆側傾
    crabAccelBankAmp: 0.055,                   // 啟動與急停變向時的慣性側壓
    crabPelvisLeanExtraRad: -5.5 * DEG2RAD,    // 橫移時軀幹略微壓低前傾進攻姿態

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

  function computeCompactStepDelta(st, dt, loc) {
    if (!st || !loc || !loc.isMoving || st.moveBlend <= 0.01) {
      return 0.0;
    }

    const speedNorm = clampNum(loc.speed / 3.0, 0.68, 1.55);
    let cadence = IK_CONFIG.cadenceBase + speedNorm * IK_CONFIG.cadenceSpeedGain;

    if (loc.isBackward) {
      cadence *= IK_CONFIG.backwardCadenceMult;
    } else if (loc.isCrouching) {
      cadence *= IK_CONFIG.crouchCadenceMult;
    }

    const briskEntryFactor = 0.96 + 0.04 * st.moveBlend;
    return cadence * dt * briskEntryFactor;
  }

  /**
   * 距離驅動橫移相位推進器（防滑冰核心）：
   * 嚴格以本幀實際橫移位移 / 動態物理步距計算角速度，確保支撐腳線性拉回與地面位移同步。
   */
  function computeGroundedCrabPhaseDelta(st, dt, loc) {
    if (!st || !loc || !loc.isMoving) {
      return 0.0;
    }

    const absLat = Math.abs(loc.rightSpeed);
    const absFwd = Math.abs(loc.forwardSpeed);
    const effectiveSpeed = Math.hypot(absLat, absFwd * 0.35);
    if (effectiveSpeed < 0.06) {
      return 0.0;
    }

    // 速度越快步距自然放大，慢移縮成緊湊小碎步；蹲姿步距收斂
    const speedT = clampNum((effectiveSpeed - 0.45) / 2.65, 0.0, 1.0);
    const strideMeters = lerpNum(IK_CONFIG.crabStrideMetersMin, IK_CONFIG.crabStrideMetersMax, speedT)
      * (1.0 - 0.18 * st.crouchBlend);

    const rawRate = (effectiveSpeed / Math.max(0.45, strideMeters)) * Math.PI * 2.0;
    const clampedRate = clampNum(rawRate, IK_CONFIG.crabMinPhaseRate, IK_CONFIG.crabMaxPhaseRate);
    return clampedRate * dt;
  }

  /**
   * MW19 鎖地式戰術橫移步態解算器（完全重做）：
   * 以「鋸齒波鎖地運動學」取代原本的正弦擺盪，徹底消除滑冰感：
   *
   * 週期 u in [0.00, 1.00)（兩腳保留真實雙腳共撐期，絕不飄浮）：
   * 1. 前導腳（Leading Leg，位於 +rightDir 側）：
   *    - [0.00, 0.40) Swing 快跨期：迅速提膝折小腿外跨，臨落地前果斷下壓鎖點。
   *    - [0.40, 1.00) Stance 鎖地拉移期：角度「嚴格線性勻速」從外跨點拉回中線，
   *                   視覺上腳掌釘死在地上把骨盆拉過去；落地初段帶強烈屈膝吸震。
   * 2. 後隨腳（Trailing Leg，位於 -rightDir 側）：
   *    - [0.00, 0.52) Stance 鎖地猛蹬期：角度「嚴格線性勻速」向反方向推展，
   *                   膝蓋從微彎強力蹬直，把重心狠狠推向移動方向。
   *    - [0.52, 0.92) Swing 極速併步期：前腳踩穩後立刻離地折膝快收併攏（防交叉穿模）。
   *    - [0.92, 1.00) Plant 落地蓄力期：踩實吸震，準備下一拍再次猛蹬。
   */
  function computeCOD19TacticalStrafeCycle(
    crabPhase,
    rightDir,
    forwardSpeed,
    speedScale,
    crouchBlend,
    lateralAccel,
    baseThigh,
    baseKnee
  ) {
    const twoPi = Math.PI * 2.0;
    const u = (((crabPhase / twoPi) % 1.0) + 1.0) % 1.0;
    const dir = rightDir >= 0.0 ? 1.0 : -1.0;

    // 速度越大步幅越開；蹲姿收斂外展幅度以維持低姿潛行感
    const amp = clampNum(speedScale, 0.55, 1.26) * (1.0 - 0.16 * crouchBlend);
    const fwdBias = clampNum(forwardSpeed * 0.11, -0.22, 0.22) * IK_CONFIG.crabForwardSwingScale;

    // -------------------------------------------------------------------------
    // 1. 前導腳（Leading Leg）運動學
    // -------------------------------------------------------------------------
    const LEAD_SWING_END = 0.40;
    const leadInner = IK_CONFIG.crabLeadInnerRollRad;
    const leadOuter = IK_CONFIG.crabLeadInnerRollRad
      + (IK_CONFIG.crabLeadOuterRollRad - IK_CONFIG.crabLeadInnerRollRad) * amp;

    let leadDirRoll = leadInner;
    let leadLift = 0.0;
    let leadPlantImpact = 0.0;
    let leadThighDelta = 0.0;
    let leadShinDelta = 0.0;
    let leadHipTwistExtra = 0.0;
    let leadStanceProgress = 0.0;

    if (u < LEAD_SWING_END) {
      // 快跨擺動期：先快出、末段精準鎖點下踩
      const swT = u / LEAD_SWING_END;
      const reachT = 1.0 - Math.pow(1.0 - swT, 2.35);
      leadDirRoll = lerpNum(leadInner, leadOuter, reachT);

      // 離地高提膝、落地前快速放腳踩實
      leadLift = Math.pow(Math.sin(swT * Math.PI), 0.72);
      // 腳跨出去時前伸微探，臨落地前小腿微向前伸準備接住體重
      const reachSnap = smoothstep01(0.62, 1.0, swT);

      leadThighDelta = IK_CONFIG.crabLeadLiftThighRad * leadLift * amp
        + IK_CONFIG.crabSagittalStaggerRad * (0.45 + 0.65 * reachT) * amp
        + fwdBias * (0.4 + 0.6 * reachT);

      leadShinDelta = IK_CONFIG.crabLeadLiftKneeRad * leadLift * amp
        + 0.10 * reachSnap * amp;

      leadHipTwistExtra = -dir * 0.12 * reachT * amp;
    } else {
      // 鎖地拉移期：嚴格線性勻速拉回，腳掌相對地面零滑動
      const stT = (u - LEAD_SWING_END) / (1.0 - LEAD_SWING_END);
      leadStanceProgress = stT;
      leadDirRoll = lerpNum(leadOuter, leadInner, stT);

      // 落地瞬間（前 28% 支撐期）產生銳利的屈膝吸震頓點
      const impactPhase = clampNum(stT / 0.28, 0.0, 1.0);
      leadPlantImpact = stT < 0.28 ? Math.sin(impactPhase * Math.PI) : 0.0;

      // 吸震後隨著骨盆被拉過腳掌正上方，承重腿穩定發力撐起
      const pullSupport = smoothstep01(0.22, 0.85, stT);

      // 隨著身體拉近，前腳的矢狀面位置從偏前線性過渡到偏中立
      const staggerStance = lerpNum(1.10, 0.30, stT);

      leadThighDelta = IK_CONFIG.crabLeadPlantThighRad * leadPlantImpact * amp
        - 0.08 * pullSupport * amp
        + IK_CONFIG.crabSagittalStaggerRad * staggerStance * amp
        + fwdBias * lerpNum(1.0, -0.35, stT);

      leadShinDelta = IK_CONFIG.crabLeadPlantKneeRad * leadPlantImpact * amp
        + IK_CONFIG.crabLeadStanceDriveKneeRad * pullSupport * amp;

      leadHipTwistExtra = -dir * lerpNum(0.12, 0.02, stT) * amp;
    }

    // -------------------------------------------------------------------------
    // 2. 後隨腳（Trailing Leg）運動學
    // -------------------------------------------------------------------------
    const TRAIL_STANCE_END = 0.52;
    const TRAIL_SWING_END = 0.92;
    const trailInner = IK_CONFIG.crabTrailInnerRollRad;
    const trailOuter = IK_CONFIG.crabTrailInnerRollRad
      + (IK_CONFIG.crabTrailOuterRollRad - IK_CONFIG.crabTrailInnerRollRad) * amp;

    let trailDirRoll = trailInner;
    let trailLift = 0.0;
    let trailPushPower = 0.0;
    let trailPlantImpact = 0.0;
    let trailThighDelta = 0.0;
    let trailShinDelta = 0.0;
    let trailHipTwistExtra = 0.0;

    if (u < TRAIL_STANCE_END) {
      // 鎖地猛蹬期：嚴格線性勻速往反方向推展，腳掌咬死地面推走身體
      const stT = u / TRAIL_STANCE_END;
      trailDirRoll = lerpNum(trailInner, trailOuter, stT);

      // 蹬伸發力曲線：後半段全力蹬直膝蓋把身體推出去
      trailPushPower = smoothstep01(0.06, 0.96, stT);
      const staggerPush = lerpNum(0.35, 1.15, stT);

      trailThighDelta = IK_CONFIG.crabTrailPushThighRad * trailPushPower * amp
        - IK_CONFIG.crabSagittalStaggerRad * staggerPush * amp
        - fwdBias * lerpNum(0.25, 1.0, stT);

      trailShinDelta = IK_CONFIG.crabTrailPushKneeRad * trailPushPower * amp;

      // 蹬地時微內扣鎖力
      trailHipTwistExtra = dir * 0.08 * trailPushPower * amp;
    } else if (u < TRAIL_SWING_END) {
      // 極速併步收腿期：前腳已踩實，後腳果斷折膝離地快收
      const swT = (u - TRAIL_STANCE_END) / (TRAIL_SWING_END - TRAIL_STANCE_END);
      const gatherT = smoothstep01(0.0, 0.92, swT);
      trailDirRoll = lerpNum(trailOuter, trailInner, gatherT);

      trailLift = Math.pow(Math.sin(swT * Math.PI), 0.68);
      const staggerGather = lerpNum(1.15, 0.35, gatherT);

      trailThighDelta = IK_CONFIG.crabTrailGatherThighRad * trailLift * amp
        - IK_CONFIG.crabSagittalStaggerRad * staggerGather * amp
        - fwdBias * lerpNum(1.0, 0.25, gatherT);

      trailShinDelta = IK_CONFIG.crabTrailGatherKneeRad * trailLift * amp;
      trailHipTwistExtra = dir * lerpNum(0.08, 0.0, gatherT) * amp;
    } else {
      // 雙腳共撐落地蓄力期：精準踩回中線旁並吸震預載
      const plT = (u - TRAIL_SWING_END) / (1.0 - TRAIL_SWING_END);
      trailDirRoll = lerpNum(trailInner, trailInner - 0.025 * amp, plT);
      trailPlantImpact = Math.sin(plT * Math.PI);

      trailThighDelta = IK_CONFIG.crabTrailPlantThighRad * trailPlantImpact * amp
        - IK_CONFIG.crabSagittalStaggerRad * 0.35 * amp
        - fwdBias * 0.25;

      trailShinDelta = IK_CONFIG.crabTrailPlantKneeRad * trailPlantImpact * amp;
      trailHipTwistExtra = 0.0;
    }

    // -------------------------------------------------------------------------
    // 3. 轉換為左右腿骨骼目標值 + 防穿模硬鎖
    // -------------------------------------------------------------------------
    const baseHipTurnY = -dir * IK_CONFIG.crabHipTurnYRad * amp;
    const minClear = IK_CONFIG.crabMinMidlineClearanceRad;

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

    // 右移時右腳=前導、左腳=後隨；左移時左腳=前導、右腳=後隨
    const leftLeg = dir > 0.0 ? trailMotion : leadMotion;
    const rightLeg = dir > 0.0 ? leadMotion : trailMotion;

    // 嚴格中線防交叉鎖：左腿 <= -minClear，右腿 >= +minClear
    leftLeg.targetRollZ = Math.min(-minClear, leftLeg.targetRollZ);
    rightLeg.targetRollZ = Math.max(minClear, rightLeg.targetRollZ);

    // -------------------------------------------------------------------------
    // 4. 骨盆重心轉移、物理幾何下沉與重量頓點
    // -------------------------------------------------------------------------
    // 兩腳當前實時張開跨度：跨度越大，骨盆在幾何上必須下沉，杜絕懸空飄浮感
    const legSpan = Math.abs(leadDirRoll - trailDirRoll);
    const geoSpanDrop = -IK_CONFIG.crabGeoSpanDropAmp * smoothstep01(0.24, 0.96, legSpan);

    // 踩地瞬間衝擊頓點（前腳主拍 + 後腳副拍）
    const impactDrop = -IK_CONFIG.crabPelvisPlantDropAmp * (leadPlantImpact + trailPlantImpact * 0.62) * amp;

    // 單腳支撐拉過中立點時的輕微抬升
    const midSupportLift = IK_CONFIG.crabPelvisLiftAmp
      * (Math.sin(leadStanceProgress * Math.PI) * 0.75 + trailPushPower * 0.35)
      * amp;

    const pelvisBobY = IK_CONFIG.crabBaseStanceDropY + geoSpanDrop + impactDrop + midSupportLift;

    // 橫向重心永遠壓在支撐腳上：後腳蹬地時略偏後蓄力，前腳一踩實重心狠壓向前腳
    const shiftToLead = smoothstep01(0.28, 0.50, u) - smoothstep01(0.76, 0.98, u) * 0.72;
    const pelvisSwayX = dir * IK_CONFIG.crabPelvisSwayAmp * (shiftToLead - 0.18) * amp;

    // 骨盆側傾：結合步態蹬地起伏與橫向加速度壓重心（變向剎車感）
    const accelBank = clampNum(-lateralAccel * 0.012, -IK_CONFIG.crabAccelBankAmp, IK_CONFIG.crabAccelBankAmp);
    const gaitRoll = -dir * IK_CONFIG.crabPelvisRollAmp
      * (trailPushPower * 0.70 - leadPlantImpact * 0.85 - trailLift * 0.45)
      * amp;
    const pelvisRollZ = gaitRoll + accelBank;

    // 骨盆隨蹬地與併步產生的微幅扭轉（帶出下盤爆發力）
    const pelvisYawDelta = -dir * IK_CONFIG.crabPelvisStepYawAmp
      * (trailPushPower * 0.75 - leadPlantImpact * 0.45 - trailLift * 0.35)
      * amp;

    // 蹬地時骨盆微向前切入
    const pelvisPushZ = -0.016 * (trailPushPower + leadPlantImpact * 0.5) * amp;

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

  function sampleGaitCycle(phase) {
    const twoPi = Math.PI * 2.0;
    const u = (((phase / twoPi) % 1.0) + 1.0) % 1.0;

    const isStance = u < 0.5;
    const stanceT = isStance ? u * 2.0 : 1.0;
    const swingT = !isStance ? (u - 0.5) * 2.0 : 0.0;

    const heelStrike = 1.0 - smoothstep01(0.0, 0.05, stanceT);
    const footRoll = smoothstep01(0.0, 0.18, stanceT) * (1.0 - smoothstep01(0.78, 0.95, stanceT));
    const toePush = smoothstep01(0.0, 0.95, stanceT);

    const tightenedSwing = smoothstep01(0.0, 0.96, swingT);
    const swingArc = Math.pow(Math.sin(tightenedSwing * Math.PI), 0.78);
    const rearProbe = smoothstep01(0.0, 0.95, swingT);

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
          crabPhase: Math.random() * Math.PI * 2.0,
          crabDir: 1.0,
          prevRightSpeed: 0.0,
          smoothedLateralAccel: 0.0,
          idleBreathPhase: Math.random() * Math.PI * 2.0,
          moveBlend: 0.0,
          crouchBlend: 0.0,
          slideBlend: 0.0,
          forwardBlend: 0.0,
          backwardBlend: 0.0,
          crabBlend: 0.0,
          appliedPelvisYaw: 0.0,
          appliedPelvisRoll: 0.0,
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

    // 相容 37_main_bootstrap_3.js 的呼叫介面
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

      const explicitStrafe = Boolean(ctx.isStrafing || soldier.isStrafing || ctx.isCrab) && absRight >= 0.14;
      const hasEnoughLateral = absRight >= IK_CONFIG.crabMinLateralSpeed;
      const lateralRatioOk = absForward < 1e-4
        ? hasEnoughLateral
        : absRight >= absForward * IK_CONFIG.crabLateralToForwardRatio;

      const isCrab = isMoving && (explicitStrafe || (hasEnoughLateral && lateralRatioOk));

      // 連續橫移權重：純橫移 = 1.0，斜向 45° 拉槍 = 0.65~0.88，前進 = 0.0
      let crabWeight = 0.0;
      if (isMoving) {
        if (explicitStrafe) {
          crabWeight = clampNum(absRight / Math.max(absRight + absForward * 0.42, 0.22), 0.68, 1.0);
        } else if (hasEnoughLateral && lateralRatioOk) {
          const ratio = absRight / Math.max(absRight + absForward, 0.001);
          crabWeight = smoothstep01(0.28, 0.70, ratio);
        }
      }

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
        crabWeight: crabWeight,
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
      const fastAlpha = expAlpha(24.0, dt);
      const crabBlendAlpha = expAlpha(20.0, dt);

      st.moveBlend = lerpNum(st.moveBlend, loc.isMoving ? 1.0 : 0.0, blendAlpha);
      st.crouchBlend = lerpNum(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, blendAlpha);
      st.slideBlend = lerpNum(st.slideBlend, loc.isSliding ? 1.0 : 0.0, fastAlpha);
      st.forwardBlend = lerpNum(st.forwardBlend, loc.isForward ? 1.0 : 0.0, blendAlpha);
      st.backwardBlend = lerpNum(st.backwardBlend, loc.isBackward ? 1.0 : 0.0, blendAlpha);
      st.crabBlend = lerpNum(st.crabBlend, loc.crabWeight, crabBlendAlpha);

      // 橫向加速度追蹤（驅動啟動/急停變向時的重心側壓感）
      const rawLateralAccel = clampNum((loc.rightSpeed - st.prevRightSpeed) / Math.max(0.008, dt), -18.0, 18.0);
      st.smoothedLateralAccel = lerpNum(st.smoothedLateralAccel, rawLateralAccel, expAlpha(14.0, dt));
      st.prevRightSpeed = loc.rightSpeed;

      // 偵測橫移方向反轉（AD 急停反拉槍）：相位偏移半拍，讓踩實腳無縫變成新方向的猛蹬腳
      if (Math.abs(loc.rightSpeed) > 0.14) {
        const newDir = loc.rightSpeed >= 0.0 ? 1.0 : -1.0;
        if (newDir !== st.crabDir) {
          if (st.crabBlend > 0.25) {
            st.crabPhase = (st.crabPhase + Math.PI) % (Math.PI * 2.0);
          } else {
            // 初次起橫移從「前導腳起跨、後隨腳發力」的乾淨起手拍切入
            st.crabPhase = 0.08 * Math.PI * 2.0;
          }
          st.crabDir = newDir;
        }
      }

      st.idleBreathPhase += dt * 1.4;
      const idleWave = Math.sin(st.idleBreathPhase) * (1.0 - 0.7 * st.moveBlend);

      // 前進/常規相位與橫移鎖地相位獨立推進
      st.phase += computeCompactStepDelta(st, dt, loc);
      if (st.crabBlend > 0.01 && loc.isMoving) {
        st.crabPhase += computeGroundedCrabPhaseDelta(st, dt, loc);
      }

      const leftGait = sampleGaitCycle(st.phase);
      const rightGait = sampleGaitCycle(st.phase + Math.PI);

      const lowStanceDrop = IK_CONFIG.baseLowPelvisY * (1.0 - 0.35 * st.crouchBlend);
      const crouchDrop = IK_CONFIG.crouchPelvisY * st.crouchBlend;
      const slideDrop = IK_CONFIG.slidePelvisY * st.slideBlend;

      const bobScale = (1.0 - 0.45 * st.crouchBlend) * (0.25 + 0.75 * st.moveBlend);
      const runBounce = Math.abs(Math.sin(st.phase));
      let pelvisBobY = runBounce * IK_CONFIG.pelvisBobAmp * bobScale;
      let pelvisSwayX = -Math.sin(st.phase) * IK_CONFIG.pelvisSwayXAmp * st.moveBlend;
      let pelvisPushZ = -runBounce * IK_CONFIG.pelvisPushZAmp * st.moveBlend * (1.0 - 0.75 * st.crabBlend);
      let pelvisYaw = -Math.sin(st.phase) * IK_CONFIG.pelvisYawAmp * st.moveBlend * (1.0 - 0.90 * st.crabBlend);
      let pelvisRoll = Math.cos(st.phase) * IK_CONFIG.pelvisRollAmp * st.moveBlend;

      // 橫移模式提高腿部追蹤響應，確保快收腿與落地頓點乾淨俐落不發糊
      const legAlpha = expAlpha(lerpNum(28.0, 42.0, st.crabBlend), dt);

      const baseThigh = IK_CONFIG.thighBaseRad
        + IK_CONFIG.thighMoveBiasRad * st.moveBlend
        + IK_CONFIG.crouchHipDelta * st.crouchBlend;

      const baseKnee = IK_CONFIG.kneeAngleRad + IK_CONFIG.crouchKneeDelta * st.crouchBlend;

      // 執行 MW19 鎖地式橫移步態解算
      const lateralSpeedScale = clampNum(Math.abs(loc.rightSpeed) / 2.25, 0.58, 1.24);
      const crabCycle = st.crabBlend > 0.005
        ? computeCOD19TacticalStrafeCycle(
            st.crabPhase,
            st.crabDir,
            loc.forwardSpeed,
            lateralSpeedScale,
            st.crouchBlend,
            st.smoothedLateralAccel,
            baseThigh,
            baseKnee
          )
        : null;

      if (crabCycle && st.crabBlend > 0.005) {
        pelvisSwayX = lerpNum(pelvisSwayX, crabCycle.pelvisSwayX, st.crabBlend);
        pelvisBobY = lerpNum(pelvisBobY, crabCycle.pelvisBobY, st.crabBlend);
        pelvisRoll = lerpNum(pelvisRoll, crabCycle.pelvisRollZ, st.crabBlend);
        pelvisPushZ = lerpNum(pelvisPushZ, crabCycle.pelvisPushZ, st.crabBlend);
      }

      const applySegmentedLeg = (legPivot, sidePrefix, gait, sideSign, crabLeg) => {
        if (!legPivot) return;
        const seg = ensureSegmentedLegRig(soldier, sidePrefix);

        const stanceDrive = gait.isStance ? (gait.toePush * 0.92 + gait.footRoll * 0.08) : 0.0;
        const swingLift = !gait.isStance ? gait.swingArc : 0.0;

        let thighRotX = baseThigh
          - stanceDrive * IK_CONFIG.thighPushBackRad * st.moveBlend
          + swingLift * IK_CONFIG.thighSwingAmpRad * st.moveBlend;

        let shinRotX = baseKnee
          + stanceDrive * IK_CONFIG.kneePushExtendRad * 0.85 * st.moveBlend
          + swingLift * IK_CONFIG.kneeSwingAddRad * st.moveBlend;

        let spreadRollZ = sideSign * IK_CONFIG.legSpreadHalfAngleRad;
        let outwardTwistY = -sideSign * IK_CONFIG.legTwistOutRad;

        if (st.crabBlend > 0.005 && crabLeg) {
          spreadRollZ = lerpNum(spreadRollZ, crabLeg.targetRollZ, st.crabBlend);
          thighRotX = lerpNum(thighRotX, crabLeg.thighRotX, st.crabBlend);
          shinRotX = lerpNum(shinRotX, crabLeg.shinRotX, st.crabBlend);
          outwardTwistY = lerpNum(outwardTwistY, outwardTwistY + crabLeg.hipTwistDeltaY, st.crabBlend);
        }

        // 雙重中線防穿模保險鎖
        const minClear = IK_CONFIG.crabMinMidlineClearanceRad;
        if (st.crabBlend > 0.15) {
          if (sideSign > 0.0) spreadRollZ = Math.max(minClear, spreadRollZ);
          else spreadRollZ = Math.min(-minClear, spreadRollZ);
        }

        legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, legAlpha);
        legPivot.rotation.z = lerpNum(legPivot.rotation.z, clampNum(spreadRollZ, -0.82, 0.82), legAlpha);

        if (seg.thigh) {
          seg.thigh.rotation.x = lerpNum(seg.thigh.rotation.x, clampNum(thighRotX, -0.55, 1.85), legAlpha);
          seg.thigh.rotation.y = lerpNum(seg.thigh.rotation.y, clampNum(outwardTwistY, -0.62, 0.62), legAlpha);
        }
        if (seg.shin) {
          seg.shin.rotation.x = lerpNum(seg.shin.rotation.x, clampNum(shinRotX, -2.20, 0.08), legAlpha);
          seg.shin.rotation.y = lerpNum(seg.shin.rotation.y, outwardTwistY * 0.32, legAlpha);
        }
      };

      applySegmentedLeg(soldier.leftLegPivot, 'Left', leftGait, -1.0, crabCycle ? crabCycle.left : null);
      applySegmentedLeg(soldier.rightLegPivot, 'Right', rightGait, 1.0, crabCycle ? crabCycle.right : null);

      // 根據是否存在獨立上身骨骼，決定骨盆半側身偏轉上限（有上身節點時啟用完整 MW19 半側身解耦）
      const hasUpperPivot = Boolean(resolveUpperBodyPivot(soldier));
      const maxPelvisYaw = hasUpperPivot ? IK_CONFIG.crabPelvisYawMaxRad : 0.14;
      const baseCrabYaw = st.crabBlend > 0.005
        ? clampNum(-loc.rightSpeed * 0.13, -maxPelvisYaw, maxPelvisYaw) * st.crabBlend
        : 0.0;
      const dynamicStepYaw = (crabCycle && st.crabBlend > 0.005)
        ? crabCycle.pelvisYawDelta * (hasUpperPivot ? 1.0 : 0.45) * st.crabBlend
        : 0.0;

      const finalPelvisYaw = pelvisYaw + baseCrabYaw + dynamicStepYaw;
      const finalPelvisRoll = pelvisRoll + st.flinchRoll * 0.25;

      st.appliedPelvisYaw = finalPelvisYaw;
      st.appliedPelvisRoll = finalPelvisRoll;

      if (soldier.bodyPivot) {
        const targetBodyY = clampNum(lowStanceDrop + crouchDrop + slideDrop + pelvisBobY, -0.38, 0.05);
        const targetLeanX = IK_CONFIG.torsoForwardLeanBaseRad
          + IK_CONFIG.torsoForwardLeanMoveRad * st.moveBlend
          + IK_CONFIG.crabPelvisLeanExtraRad * st.crabBlend
          + st.flinchPitch * 0.25
          + (hasUpperPivot ? 0.0 : st.fireKick * 0.35);

        const bodyPosAlpha = expAlpha(lerpNum(22.0, 34.0, st.crabBlend), dt);
        const bodyRotAlpha = expAlpha(lerpNum(16.0, 26.0, st.crabBlend), dt);

        soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, pelvisSwayX + idleWave * 0.002, bodyPosAlpha);
        soldier.bodyPivot.position.y = lerpNum(soldier.bodyPivot.position.y, targetBodyY, bodyPosAlpha);
        soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, pelvisPushZ, bodyPosAlpha);

        soldier.bodyPivot.rotation.x = lerpNum(soldier.bodyPivot.rotation.x, clampNum(targetLeanX, -0.50, 0.22), bodyRotAlpha);
        soldier.bodyPivot.rotation.y = lerpNum(soldier.bodyPivot.rotation.y, finalPelvisYaw, bodyRotAlpha);
        soldier.bodyPivot.rotation.z = lerpNum(soldier.bodyPivot.rotation.z, finalPelvisRoll, bodyRotAlpha);
      }
    }

    /**
     * 上下半身解耦（Upper-Lower Dissociation）：
     * 下盤隨橫移步態半側身蹬地發力時，上半身反向鎖死瞄準線，並疊加開火後座與受擊硬直。
     */
    _stepUpperBody(soldier, st, dt, ctx) {
      const upperPivot = resolveUpperBodyPivot(soldier);
      if (!upperPivot) return;

      const upperAlpha = expAlpha(26.0, dt);
      const hasTarget = ctx && ctx.hasTarget !== false;
      const counterScale = hasTarget ? IK_CONFIG.crabUpperCounterYawRatio : 0.45;

      const counterYaw = -st.appliedPelvisYaw * counterScale + st.flinchYaw * 0.55;
      const counterRoll = -st.appliedPelvisRoll * 0.72 + st.flinchRoll * 0.45;
      const recoilPitch = st.fireKick + st.flinchPitch * 0.65;

      upperPivot.rotation.x = lerpNum(upperPivot.rotation.x, clampNum(recoilPitch, -0.25, 0.30), upperAlpha);
      upperPivot.rotation.y = lerpNum(upperPivot.rotation.y, clampNum(counterYaw, -0.45, 0.45), upperAlpha);
      upperPivot.rotation.z = lerpNum(upperPivot.rotation.z, clampNum(counterRoll, -0.25, 0.25), upperAlpha);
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

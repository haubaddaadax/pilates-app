export type BrushColor = 'primary' | 'stretch' | 'comp';

export interface PinTag {
  id: string;
  meshName: string;
  pos: [number, number, number];
  title: string;
  cue: string;
  role: BrushColor;
}

export interface AnatomyNote {
  id: string;
  title: string;
  enTitle: string;
  category: string;
  equipment: string;
  has3DClip: boolean;
  /** Standard anatomical muscle prefixes */
  standardPrimary: string[];
  standardStretch: string[];
  standardComp: string[];
  /** User's own painted feeling map: meshName -> BrushColor */
  userPainted: Record<string, BrushColor>;
  /** 3D anatomical callout pins on the model (like Fig-4 diagram labels) */
  pins?: PinTag[];
  /** Keyframes/cues */
  cues: string[];
  /** Mind-muscle connection "邪修" tips */
  hacks: string[];
  /** User freeform note text */
  userNote: string;
  /** Saved camera + animation phase snapshot */
  snapshot?: {
    camPos: [number, number, number];
    target: [number, number, number];
    animTime: number;
  };
  updatedAt: string;
}

export const MUSCLE_CN: Record<string, string> = {
  Abductor_Pollicis_Longus: '拇长展肌',
  Adductor_Brevis: '短收肌',
  Adductor_Longus: '长收肌',
  Adductor_Magnus: '大收肌',
  Anal_Sphincter_External: '肛门外括约肌',
  Anal_Sphincter_External_Superficial: '肛门外括约肌浅部',
  Anconeus: '肘肌',
  Auricular_Cartilage: '耳廓软骨',
  Biceps_Brachii: '肱二头肌',
  Biceps_Femoris_Long_Head: '股二头肌长头',
  Biceps_Femoris_Short_Head: '股二头肌短头',
  Brachialis: '肱肌',
  Brachioradialis: '肱桡肌',
  Buccinator: '颊肌',
  Coccygeus: '尾骨肌',
  Corabrachialis: '喙肱肌',
  Corrugator_Supercilii: '皱眉肌',
  Deep_Transverse_Perineal: '会阴深横肌',
  Deltoid_Anterior: '三角肌前束',
  Deltoid_Middle: '三角肌中束',
  Deltoid_Posterior: '三角肌后束',
  Depressor_Anguli_Oris: '降口角肌',
  Depressor_Labii_Inferioris: '降下唇肌',
  Depressor_Septi_Nasi: '降鼻中隔肌',
  Depressor_Supercilii: '降眉肌',
  Digastric: '二腹肌',
  Extensor_Carpi_Radialis_Brevis: '桡侧腕短伸肌',
  Extensor_Carpi_Radialis_Longus: '桡侧腕长伸肌',
  Extensor_Carpi_Ulnaris: '尺侧腕伸肌',
  Extensor_Digiti_Minimi: '小指伸肌',
  Extensor_Digitorum: '指总伸肌',
  Extensor_Digitorum_Longus: '趾长伸肌',
  Extensor_Hallucis_Longus: '𧿹长伸肌',
  Extensor_Indicis: '示指伸肌',
  Extensor_Pollicis_Brevis: '拇短伸肌',
  Extensor_Pollicis_Longus: '拇长伸肌',
  External_Oblique: '腹外斜肌',
  Fibularis_Brevis: '腓骨短肌',
  Fibularis_Longus: '腓骨长肌',
  Flexor_Carpi_Radialis: '桡侧腕屈肌',
  Flexor_Carpi_Ulnaris: '尺侧腕屈肌',
  Flexor_Digitorum_Longus: '趾长屈肌',
  Flexor_Digitorum_Profundus: '指深屈肌',
  Flexor_Digitorum_Superficialis: '指浅屈肌',
  Flexor_Hallucis_Longus: '𧿹长屈肌',
  Flexor_Pollicis_Longus: '拇长屈肌',
  Gastrocnemius_Lateral_Medial: '腓肠肌（内/外侧头）',
  Genioglossus: '颏舌肌',
  Gluteus_Maximus: '臀大肌',
  Gluteus_Medius: '臀中肌',
  Gluteus_Minimus: '臀小肌',
  Gracilis: '股薄肌',
  Greater_Alar_Cartilage: '大翼软骨',
  Iliacus: '髂肌',
  Iliococygeus: '髂尾肌',
  Iliocostalis_Lumborum: '腰髂肋肌（下背）',
  Illiotibial_Tract: '髂胫束',
  Infraspinatus: '冈下肌',
  Ischium: '坐骨',
  Lateral_Nasal_Cartilage: '鼻外侧软骨',
  Latissimus_Dorsi: '背阔肌',
  Levator_Labii_Superioris: '提上唇肌',
  Levator_Labii_Superioris_Alaeque_Nasi: '提上唇鼻翼肌',
  Levator_Scapulae: '肩胛提肌',
  Longissimus_Thoracis: '胸最长肌（竖脊肌）',
  Masseter_Deep: '咬肌深部',
  Masseter_Superficial: '咬肌浅部',
  Mentalis: '颏肌',
  Mylohyoid: '下颌舌骨肌',
  Nasalis_Alar: '鼻肌翼部',
  Nasalis_Transverese: '鼻肌横部',
  Occipitofrontalis_Frontal: '枕额肌额腹',
  Occipitofrontalis_Occipital: '枕额肌枕腹',
  Omohyoid: '肩胛舌骨肌',
  Orbicularis_Oculi: '眼轮匝肌',
  Orbicularis_Oris: '口轮匝肌',
  Palmaris_Longus: '掌长肌',
  Patellar_Ligament: '髌韧带',
  Pectineus: '耻骨肌',
  Pectoralis_Major_01_Clavicular: '胸大肌上束（锁骨部）',
  Pectoralis_Major_02_Sternocostal: '胸大肌中束（胸肋部）',
  Pectoralis_Major_03_Abdominal: '胸大肌下束',
  Pectoralis_Minor: '胸小肌',
  Procerus: '降眉间肌',
  Pronator_Quadratus: '旋前方肌',
  Pronator_Teres: '旋前圆肌',
  Psoas_Major: '腰大肌',
  Psoas_Minor: '腰小肌',
  Pubococcygeus: '耻骨尾骨肌',
  Puborectalis: '耻骨直肠肌',
  Rectus_Abdominis: '腹直肌',
  Rectus_Femoris: '股直肌',
  Rhomboideus_Major: '大菱形肌',
  Rhomboideus_Minor: '小菱形肌',
  Risorius: '笑肌',
  Sartorius: '缝匠肌',
  Scalenus_Medius: '中斜角肌',
  Semimembranosus: '半膜肌',
  Semispinalis_Capitis_Lateral: '头半棘肌外侧部',
  Semispinalis_Capitis_Medial: '头半棘肌内侧部',
  Semitendinosus: '半腱肌',
  Septal_Cartilage: '鼻中隔软骨',
  Serratus_Anterior: '前锯肌',
  Serratus_Posterior_Inferior: '下后锯肌',
  Serratus_Posterior_Superior: '上后锯肌',
  Soleus: '比目鱼肌',
  Spinalis_Thoracis: '胸棘肌（竖脊肌）',
  Splenius_Capitis: '头夹肌',
  Splenius_Cervicis: '颈夹肌',
  Sternocleidomastoid: '胸锁乳突肌',
  Sternohyoid: '胸骨舌骨肌',
  Subscapularis: '肩胛下肌',
  Superficial_Transverse_Perineal: '会阴浅横肌',
  Supinator: '旋后肌',
  Supraspinatus: '冈上肌',
  Temporalis: '颞肌',
  Tensor_Fascia_Lata: '阔筋膜张肌',
  Teres_Major: '大圆肌',
  Teres_Minor: '小圆肌',
  Tibialis_Anterior: '胫骨前肌',
  Trapezius_01_Upper: '斜方肌上束',
  Trapezius_02_Middle: '斜方肌中束',
  Trapezius_03_Lower: '斜方肌下束',
  Triceps_Lateral_Long_Heads: '肱三头肌（长/外侧头）',
  Triceps_Medial_Head: '肱三头肌内侧头',
  Vastus_Intermedius: '股中间肌',
  Vastus_Lateralis: '股外侧肌',
  Vastus_Medialis: '股内侧肌',
  Zygomaticus_Major: '颧大肌',
  Zygomaticus_Minor: '颧小肌',
};

export function getMuscleCn(meshName: string): string {
  const side =
    meshName.endsWith('_R') || meshName.endsWith('.R')
      ? '（右）'
      : meshName.endsWith('_L') || meshName.endsWith('.L')
      ? '（左）'
      : '';
  const base = meshName.replace(/\.\d+$/, '').replace(/_(R|L)$/, '').replace(/\.(R|L)$/, '');
  for (const [k, cn] of Object.entries(MUSCLE_CN)) {
    if (base === k || base.startsWith(k)) return `${cn}${side}`;
  }
  return meshName.replace(/_/g, ' ');
}

export const INITIAL_NOTES: AnatomyNote[] = [
  {
    id: 'rdl',
    title: '罗马尼亚硬拉',
    enTitle: 'Romanian Deadlift (RDL)',
    category: '下肢后侧链 · 屈髋',
    equipment: '杠铃',
    has3DClip: true,
    standardPrimary: ['Biceps_Femoris_', 'Semitendinosus', 'Semimembranosus', 'Gluteus_Maximus'],
    standardStretch: ['Biceps_Femoris_', 'Semitendinosus', 'Semimembranosus'],
    standardComp: ['Iliocostalis_Lumborum', 'Longissimus_Thoracis'],
    userPainted: {},
    pins: [
      {
        id: 'pin_rdl_1',
        meshName: 'Gluteus_Maximus',
        pos: [-0.11, 0.88, -0.11],
        title: '臀大肌（主发力）',
        cue: '推门关屁股法 · 顶髋起身',
        role: 'primary',
      },
      {
        id: 'pin_rdl_2',
        meshName: 'Biceps_Femoris_Long_Head_R',
        pos: [0.11, 0.65, -0.07],
        title: '股二头肌长头',
        cue: '前脚掌微垫 1cm · 强牵拉感',
        role: 'stretch',
      },
      {
        id: 'pin_rdl_3',
        meshName: 'Longissimus_Thoracis',
        pos: [-0.06, 1.12, -0.09],
        title: '竖脊肌（防代偿）',
        cue: '腋下夹紧钞票 · 脊柱中立',
        role: 'comp',
      },
    ],
    cues: [
      '双脚与髋同宽踩实，膝盖微屈约 12° 并全程锁定角度',
      '脊柱中立收紧核心，靠“髋关节向后折叠”下放杠铃',
      '杠铃贴着大腿前侧滑动至膝盖附近，后侧链拉紧后顶髋起身',
    ],
    hacks: [
      '【推门关屁股法】想象身后有扇门，用屁股往后去顶开门，而不是弯腰往下够',
      '【前脚掌微垫薄片 / 赤脚抓地】前脚掌垫高 1cm，重心微移足跟，腘绳肌预牵拉感瞬间翻倍',
      '【腋下夹钞票】全程假装用两侧腋下夹紧两张纸，锁定背阔肌防止含胸和下背代偿',
      '【不过度贪深】感觉大腿后侧拉紧到极限立刻顶髋，避免腰椎反弓借力',
    ],
    userNote: '今天用 56° 屈髋幅度练习，前脚掌垫了 1cm 薄片后，股二头肌长头募集感特别明显，下背完全不酸！',
    updatedAt: '今天 12:10',
  },
  {
    id: 'hip_thrust',
    title: '杠铃臀推',
    enTitle: 'Barbell Hip Thrust',
    category: '蜜桃臀 · 髋伸展',
    equipment: '卧推凳 + 杠铃',
    has3DClip: false,
    standardPrimary: ['Gluteus_Maximus', 'Gluteus_Medius'],
    standardStretch: ['Rectus_Femoris'],
    standardComp: ['Iliocostalis_Lumborum', 'Biceps_Femoris_'],
    userPainted: {},
    pins: [
      {
        id: 'pin_ht_1',
        meshName: 'Gluteus_Maximus',
        pos: [-0.12, 0.87, -0.11],
        title: '臀大肌',
        cue: '耻骨找肚脐 · 顶峰夹臀 1 秒',
        role: 'primary',
      },
      {
        id: 'pin_ht_2',
        meshName: 'Gluteus_Medius',
        pos: [0.15, 0.96, -0.05],
        title: '臀中肌（上缘）',
        cue: '膝盖套弹力带微外展',
        role: 'primary',
      },
    ],
    cues: [
      '肩胛骨下缘贴在凳边，顶峰时小腿垂直地面',
      '下巴微收看向前方，避免仰头导致腰椎过伸',
    ],
    hacks: [
      '【肋骨下压 + 骨盆后倾】顶峰时想象“耻骨找肚脐”，只夹臀不顶腰，瞬间告别腰酸',
      '【膝盖套弹力带微外展】全程对抗弹力带向外撑，臀中肌/臀上缘同步炸裂',
    ],
    userNote: '注意小腿别放太远，否则变成腘绳肌发力；放太近又变成大腿前侧酸。',
    updatedAt: '今天 11:55',
  },
  {
    id: 'bench_press',
    title: '杠铃卧推',
    enTitle: 'Barbell Bench Press',
    category: '上肢推 · 胸大肌',
    equipment: '卧推凳 + 杠铃',
    has3DClip: false,
    standardPrimary: ['Pectoralis_Major_'],
    standardStretch: ['Pectoralis_Major_'],
    standardComp: ['Deltoid_Anterior', 'Triceps_'],
    userPainted: {},
    pins: [
      {
        id: 'pin_bp_1',
        meshName: 'Pectoralis_Major_02_Sternocostal',
        pos: [-0.1, 1.33, 0.11],
        title: '胸大肌中束',
        cue: '假装把杠铃往外“掰弯”',
        role: 'primary',
      },
      {
        id: 'pin_bp_2',
        meshName: 'Deltoid_Anterior',
        pos: [0.21, 1.38, 0.06],
        title: '三角肌前束（易代偿）',
        cue: '沉肩后缩 · 避免耸肩顶杠',
        role: 'comp',
      },
    ],
    cues: [
      '后脑勺、上背、臀部贴实凳面，双脚全程踩稳地面',
      '沉肩后缩肩胛骨，大臂与躯干呈约 45°–55° 夹角下放至下胸',
    ],
    hacks: [
      '【掰断杠铃法】双手握杠后假装往外“掰弯”杠铃，手肘自然内收、胸大肌立刻锁紧',
      '【胸口迎杠】不是把杠铃砸向胸口，而是挺胸向上去够杠铃',
    ],
    userNote: '手腕保持中立平行抓握，不要过度塌腕。',
    updatedAt: '今天 11:47',
  },
  {
    id: 'lat_pulldown',
    title: '高位下拉',
    enTitle: 'Lat Pulldown',
    category: '美背 · 垂直拉',
    equipment: '龙门架',
    has3DClip: false,
    standardPrimary: ['Latissimus_Dorsi'],
    standardStretch: ['Latissimus_Dorsi'],
    standardComp: ['Biceps_Brachii', 'Trapezius_01_Upper'],
    userPainted: {},
    pins: [
      {
        id: 'pin_lp_1',
        meshName: 'Latissimus_Dorsi',
        pos: [-0.14, 1.19, -0.09],
        title: '背阔肌（外侧腰部）',
        cue: '手肘往两侧裤兜里插',
        role: 'primary',
      },
      {
        id: 'pin_lp_2',
        meshName: 'Trapezius_01_Upper',
        pos: [0.09, 1.44, -0.07],
        title: '斜方肌上束（防耸肩）',
        cue: '先沉肩再拉动横杆',
        role: 'comp',
      },
    ],
    cues: [
      '先做肩胛骨下沉启动，再顺势拉动横杆至锁骨上方',
      '躯干微后倾 10°–15°，保持胸椎挺拔不借力晃动',
    ],
    hacks: [
      '【空握钩手法】大拇指不扣死横杆，像挂钩一样用无名指/小指带力，二头肌代偿少一半',
      '【手肘插裤兜】下拉时不去想“把手拉下来”，而是想“把两个手肘往两侧裤兜里插”',
    ],
    userNote: '轻重量慢放离心阶段，感受背阔肌被拉到最长。',
    updatedAt: '今天 11:54',
  },
];

export function matchPrefix(meshName: string, prefixes: string[]): boolean {
  const base = meshName.replace(/\.\d+$/, '').replace(/_(R|L)$/, '').replace(/\.(R|L)$/, '');
  return prefixes.some((p) => base === p || base.startsWith(p) || meshName.startsWith(p));
}

export interface FreeExerciseItem {
  name: string;
  nameZh?: string;
  equipment?: string | null;
  category?: string;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions?: string[];
  instructionsZh?: string[];
}

export const EQUIPMENT_CN: Record<string, string> = {
  barbell: '杠铃',
  dumbbell: '哑铃',
  cable: '龙门架/绳索',
  machine: '固定器械',
  'body only': '徒手自重',
  bands: '弹力带',
  kettlebells: '壶铃',
  'e-z curl bar': '曲杆',
  'exercise ball': '健身球',
  'medicine ball': '药球',
  'foam roll': '泡沫轴',
  other: '其他器械',
};

export const CATEGORY_CN: Record<string, string> = {
  strength: '力量训练',
  stretching: '拉伸放松',
  plyometrics: '爆发弹跳',
  powerlifting: '力量举',
  'olympic weightlifting': '奥林匹克举重',
  strongman: '大力士',
  cardio: '心肺有氧',
};

export const DB_MUSCLE_TO_MESHES: Record<string, string[]> = {
  chest: ['Pectoralis_Major_'],
  lats: ['Latissimus_Dorsi', 'Teres_Major'],
  'middle back': ['Rhomboideus_Major', 'Rhomboideus_Minor', 'Trapezius_02_Middle', 'Trapezius_03_Lower'],
  'lower back': ['Iliocostalis_Lumborum', 'Longissimus_Thoracis', 'Spinalis_Thoracis'],
  traps: ['Trapezius_01_Upper', 'Trapezius_02_Middle', 'Trapezius_03_Lower'],
  shoulders: ['Deltoid_Anterior', 'Deltoid_Middle', 'Deltoid_Posterior'],
  biceps: ['Biceps_Brachii', 'Brachialis'],
  triceps: ['Triceps_Lateral_Long_Heads', 'Triceps_Medial_Head'],
  forearms: ['Brachioradialis', 'Flexor_Carpi_Radialis', 'Flexor_Carpi_Ulnaris'],
  abdominals: ['Rectus_Abdominis', 'External_Oblique'],
  quadriceps: ['Rectus_Femoris', 'Vastus_Lateralis', 'Vastus_Medialis', 'Vastus_Intermedius'],
  hamstrings: ['Biceps_Femoris_', 'Semitendinosus', 'Semimembranosus'],
  glutes: ['Gluteus_Maximus', 'Gluteus_Medius', 'Gluteus_Minimus'],
  calves: ['Gastrocnemius_Lateral_Medial', 'Soleus'],
  adductors: ['Adductor_Magnus', 'Adductor_Longus', 'Adductor_Brevis'],
  abductors: ['Gluteus_Medius', 'Gluteus_Minimus', 'Tensor_Fascia_Lata'],
  neck: ['Sternocleidomastoid'],
};

export const MUSCLE_GROUP_CN: Record<string, string> = {
  chest: '胸部',
  lats: '背阔肌',
  'middle back': '中背部',
  'lower back': '下背部',
  shoulders: '肩部',
  biceps: '肱二头肌',
  triceps: '肱三头肌',
  forearms: '前臂',
  abdominals: '核心腹肌',
  quadriceps: '股四头肌',
  hamstrings: '腘绳肌',
  glutes: '臀部',
  calves: '小腿',
  adductors: '大腿内侧',
  abductors: '臀中/外展',
  traps: '斜方肌',
  neck: '颈部',
};

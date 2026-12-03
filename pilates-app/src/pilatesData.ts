export type PilatesCategory = 'all' | 'core' | 'posture' | 'flexibility' | 'recovery';

export interface PilatesLesson {
  id: string;
  title: string;
  subtitle: string;
  category: Exclude<PilatesCategory, 'all'>;
  durationMin: number;
  sets: number;
  kcal: number;
  level: '初级' | '中级' | '进阶';
  focusMuscles: string;
  cues: string[];
  accentGradient: string;
  coverImage?: string;
  isFromServer?: boolean;
  serverLessonId?: string;
}

export const CATEGORY_LABELS: Record<PilatesCategory, string> = {
  all: '全部',
  core: '核心塑形',
  posture: '肩颈体态',
  flexibility: '脊柱伸展',
  recovery: '舒缓修复',
};

export const DEMO_PILATES_LESSONS: PilatesLesson[] = [
  {
    id: 'hundred-core',
    title: '百次拍击核心激活',
    subtitle: 'Tone & sculpt your core',
    category: 'core',
    durationMin: 10,
    sets: 2,
    kcal: 110,
    level: '初级',
    focusMuscles: '腹横肌 · 腹直肌 · 骨盆底肌',
    cues: [
      '仰卧屈膝桌面位，下背部轻贴垫面保持中立位',
      '呼气卷起肩胛骨下角，双臂伸直上下小幅高频拍动',
      '每吸气 5 拍、呼气 5 拍，保持核心稳定不耸肩',
    ],
    accentGradient: 'linear-gradient(145deg, #272d3a 0%, #14171f 100%)',
    coverImage: '/cards/card_1.jpg',
  },
  {
    id: 'swan-posture',
    title: '天鹅伸展与开肩美背',
    subtitle: 'Upper Back & Posture',
    category: 'posture',
    durationMin: 12,
    sets: 3,
    kcal: 95,
    level: '初级',
    focusMuscles: '竖脊肌 · 中下斜方肌 · 菱形肌',
    cues: [
      '俯卧耻骨轻压垫面，肚脐微收离开垫面保护腰椎',
      '吸气时胸椎一节节向前上方延展抬起，双肩远离耳朵',
      '呼气缓慢回落，感受背部肌群控制感',
    ],
    accentGradient: 'linear-gradient(145deg, #2c3545 0%, #181d27 100%)',
    coverImage: '/cards/card_2.jpg',
  },
  {
    id: 'spine-twist',
    title: '脊柱旋转与侧腰雕刻',
    subtitle: 'Deep Stabilizer Flow',
    category: 'flexibility',
    durationMin: 15,
    sets: 3,
    kcal: 130,
    level: '中级',
    focusMuscles: '腹内外斜肌 · 脊柱深层稳定肌',
    cues: [
      '长坐骨盆垂直于垫面，若腘绳肌紧绷可微屈膝',
      '吸气拉长脊柱向上，呼气从肋骨带动向一侧旋转',
      '保持双侧坐骨均匀压实地面，骨盆不跟随转动',
    ],
    accentGradient: 'linear-gradient(145deg, #1f2937 0%, #111827 100%)',
    coverImage: '/cards/card_3.jpg',
  },
  {
    id: 'pelvic-curl',
    title: '骨盆卷动与臀腿塑形',
    subtitle: 'Pelvic Curl & Glute Line',
    category: 'recovery',
    durationMin: 10,
    sets: 2,
    kcal: 85,
    level: '初级',
    focusMuscles: '臀大肌 · 腘绳肌 · 多裂肌',
    cues: [
      '仰卧双脚与髋同宽，呼气先做骨盆后倾再逐节抬离地面',
      '顶峰保持肋骨不外翻，大腿内侧保持微夹控制',
      '吸气停留，呼气从胸椎开始一节节像珍珠项链般落回',
    ],
    accentGradient: 'linear-gradient(145deg, #33292a 0%, #191518 100%)',
    coverImage: '/cards/card_4.jpg',
  },
];

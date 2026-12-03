import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  CATEGORY_LABELS,
  DEMO_PILATES_LESSONS,
  PilatesCategory,
  PilatesLesson,
} from './pilatesData';

type TabId = 'home' | 'workouts' | 'session' | 'ai' | 'profile';
type AppRole = 'student' | 'coach';

const BUILD_ROLE: AppRole =
  (import.meta.env.VITE_APP_ROLE as AppRole) === 'coach' ? 'coach' : 'student';

function getDefaultApiBase(): string {
  const saved = localStorage.getItem('pilates_api_base');
  if (saved) return saved;
  if (typeof window !== 'undefined') {
    if (window.location.protocol === 'capacitor:' || window.location.protocol === 'file:') {
      return 'http://10.0.2.2:3001';
    }
    // 浏览器 / iOS PWA 直接同源请求 /api/...
    return '';
  }
  return '';
}

const assetUrl = (relPath: string) => {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.replace(/\/$/, '')}/${relPath.replace(/^\//, '')}`;
};

type ServerUser = {
  id: string;
  username: string;
  role: AppRole;
};

type CoachCourse = {
  id: string;
  title: string;
  description?: string;
  lessons?: Array<{ id: string; title: string; durationSec?: number; status?: string }>;
};

type CoachStudent = {
  id: string;
  username: string;
};

export default function App() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const swipeTrackRef = useRef<HTMLDivElement | null>(null);
  const swipeStartXRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [category, setCategory] = useState<PilatesCategory>('all');
  const [searchText, setSearchText] = useState('');
  const [selectedLesson, setSelectedLesson] = useState<PilatesLesson>(DEMO_PILATES_LESSONS[0]);

  const [swipeOffset, setSwipeOffset] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);

  const [sessionRunning, setSessionRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiProviderLabel, setAiProviderLabel] = useState('DeepSeek 普拉提专业教练');
  const [deepseekKey, setDeepseekKey] = useState(() => localStorage.getItem('pilates_deepseek_key') || '');
  const [aiReply, setAiReply] = useState<string>(
    BUILD_ROLE === 'coach'
      ? '你好教练！我是基于 DeepSeek 的普拉提教学助手，仅解答普拉提专业问题（动作编排、呼吸控制、防代偿指导）。'
      : '你好！我是你的专属普拉提教练（DeepSeek 驱动），仅提供普拉提呼吸节奏、体态评估与安全跟练建议。'
  );

  const [apiBase, setApiBase] = useState<string>(getDefaultApiBase);
  const [token, setToken] = useState<string>(() => localStorage.getItem(`pilates_token_${BUILD_ROLE}`) || '');
  const [user, setUser] = useState<ServerUser | null>(() => {
    try {
      const raw = localStorage.getItem(`pilates_user_${BUILD_ROLE}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const [serverLessons, setServerLessons] = useState<PilatesLesson[]>([]);
  const [coachCourses, setCoachCourses] = useState<CoachCourse[]>([]);
  const [coachStudents, setCoachStudents] = useState<CoachStudent[]>([]);

  const [loginName, setLoginName] = useState(BUILD_ROLE === 'coach' ? 'coach' : 'student');
  const [loginPass, setLoginPass] = useState(BUILD_ROLE === 'coach' ? 'coach123' : 'student123');
  const [authStatus, setAuthStatus] = useState('');
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [videoStatusMsg, setVideoStatusMsg] = useState<string>('');

  // 老师端表单状态
  const [newCourseTitle, setNewCourseTitle] = useState('');
  const [newCourseDesc, setNewCourseDesc] = useState('');
  const [uploadCourseId, setUploadCourseId] = useState('');
  const [uploadLessonTitle, setUploadLessonTitle] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentPass, setNewStudentPass] = useState('123456');
  const [enrollCourseId, setEnrollCourseId] = useState('');
  const [enrollStudentId, setEnrollStudentId] = useState('');
  const [coachNotice, setCoachNotice] = useState('');

  const apiUrl = (path: string) => `${apiBase.replace(/\/$/, '')}${path}`;

  const switchTab = (next: TabId) => {
    if (next === activeTab) return;
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> };
    };
    try {
      if (!doc.startViewTransition) {
        setActiveTab(next);
        requestAnimationFrame(() => stageRef.current?.focus({ preventScroll: true }));
        return;
      }
      const transition = doc.startViewTransition(() => {
        setActiveTab(next);
      });
      transition.finished
        .finally(() => {
          stageRef.current?.focus({ preventScroll: true });
        })
        .catch(() => {});
    } catch {
      setActiveTab(next);
    }
  };

  useEffect(() => {
    if (!sessionRunning) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sessionRunning]);

  const breathCycle = elapsedSec % 12;
  const breathPhase =
    breathCycle < 4
      ? { label: '深吸气 · 肋骨向两侧打开', scale: 1.08 }
      : breathCycle < 6
        ? { label: '保持核心 · 骨盆稳定中立', scale: 1.12 }
        : { label: '缓慢呼气 · 肚脐轻收向脊柱', scale: 0.92 };

  const loadCoachData = async (authToken: string) => {
    try {
      const [cRes, sRes] = await Promise.all([
        fetch(apiUrl('/api/coach/courses'), { headers: { Authorization: `Bearer ${authToken}` } }),
        fetch(apiUrl('/api/coach/students'), { headers: { Authorization: `Bearer ${authToken}` } }),
      ]);
      if (cRes.ok) {
        const cData = await cRes.json();
        const courses: CoachCourse[] = cData.courses || [];
        setCoachCourses(courses);
        if (courses[0] && !enrollCourseId) setEnrollCourseId(courses[0].id);
        if (courses[0] && !uploadCourseId) setUploadCourseId(courses[0].id);
      }
      if (sRes.ok) {
        const sData = await sRes.json();
        const students: CoachStudent[] = sData.students || [];
        setCoachStudents(students);
        if (students[0] && !enrollStudentId) setEnrollStudentId(students[0].id);
      }
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    if (!token || !user) return;
    if (user.role === 'coach') {
      loadCoachData(token);
      return;
    }
    fetch(apiUrl('/api/student/courses'), {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.courses) return;
        const mapped: PilatesLesson[] = [];
        for (const c of data.courses) {
          const lessons = c.lessons || [];
          if (lessons.length === 0) {
            mapped.push({
              id: `srv_course_${c.id}`,
              isFromServer: true,
              title: c.title,
              subtitle: c.description || '云端课程（待上传视频）',
              category: 'core',
              durationMin: 15,
              sets: 3,
              kcal: 110,
              level: '初级',
              focusMuscles: '核心肌群 · 呼吸控制',
              cues: ['老师暂未上传本课程视频，请先使用下方呼吸跟练或等待老师上传。'],
              accentGradient: 'linear-gradient(145deg, #272d3a 0%, #14171f 100%)',
            });
            continue;
          }
          for (const l of lessons) {
            mapped.push({
              id: `srv_${l.id}`,
              serverLessonId: l.id,
              isFromServer: true,
              title: l.title || c.title,
              subtitle: c.title || 'Pilates Course',
              category: 'core',
              durationMin: Math.max(5, Math.round((l.durationSec || 600) / 60)),
              sets: 3,
              kcal: 120,
              level: '中级',
              focusMuscles: '核心肌群 · 脊柱控制',
              cues: [
                '跟随视频节奏保持横向肋骨呼吸',
                '动作全程以控制代替惯性，避免塌腰或耸肩',
              ],
              accentGradient: 'linear-gradient(145deg, #272d3a 0%, #14171f 100%)',
            });
          }
        }
        setServerLessons(mapped);
      })
      .catch(() => {});
  }, [token, user, apiBase]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !streamUrl) return;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    const resolvedStream = streamUrl.startsWith('http') ? streamUrl : apiUrl(streamUrl);
    if (Hls.isSupported()) {
      const hls = new Hls();
      hls.loadSource(resolvedStream);
      hls.attachMedia(video);
      hlsRef.current = hls;
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = resolvedStream;
    }
    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [streamUrl]);

  const allLessons = useMemo(
    () => [...serverLessons, ...DEMO_PILATES_LESSONS],
    [serverLessons]
  );

  const filteredLessons = useMemo(() => {
    return allLessons.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        return (
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.focusMuscles.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allLessons, category, searchText]);

  const startLesson = async (lesson: PilatesLesson) => {
    setSelectedLesson(lesson);
    setElapsedSec(0);
    setSessionRunning(true);
    setStreamUrl(null);
    setVideoStatusMsg('');

    if (lesson.isFromServer && lesson.serverLessonId && token) {
      try {
        const res = await fetch(apiUrl(`/api/student/lessons/${lesson.serverLessonId}/play-info`), {
          headers: { Authorization: `Bearer ${token}` },
        });
        const info = await res.json();
        if (res.ok && (info.streamPath || info.streamUrl)) {
          setStreamUrl(info.streamPath || info.streamUrl);
        } else {
          setVideoStatusMsg(info.error || '暂无可播放视频，请等待老师上传或转码完成');
        }
      } catch {
        setVideoStatusMsg('无法连接服务器获取视频流');
      }
    } else if (lesson.isFromServer) {
      setVideoStatusMsg('该课程暂无教学视频，待老师上传后即可在此观看');
    } else {
      setVideoStatusMsg('暂无教学视频（当前为本地示范课，老师上传云端视频后即可直接播放）');
    }
    switchTab('session');
  };

  const handleSwipeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    swipeStartXRef.current = e.clientX - swipeOffset;
    setIsSwiping(true);
  };

  const handleSwipeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSwiping || !swipeTrackRef.current) return;
    const maxOffset = Math.max(swipeTrackRef.current.clientWidth - 46, 0);
    setSwipeOffset(Math.min(Math.max(0, e.clientX - swipeStartXRef.current), maxOffset));
  };

  const handleSwipeEnd = () => {
    if (!isSwiping || !swipeTrackRef.current) return;
    const maxOffset = Math.max(swipeTrackRef.current.clientWidth - 46, 1);
    if (swipeOffset > maxOffset * 0.62) {
      startLesson(selectedLesson);
    }
    setIsSwiping(false);
    setSwipeOffset(0);
  };

  const handleAskAi = async (questionText?: string) => {
    const q = (questionText ?? aiPrompt).trim();
    if (!q || aiLoading) return;
    setAiPrompt('');
    setAiLoading(true);
    try {
      const res = await fetch(apiUrl('/api/ai/pilates-chat'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          role: BUILD_ROLE,
          lessonTitle: selectedLesson.title,
          apiKey: deepseekKey.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.reply) {
        setAiReply(data.reply);
        setAiProviderLabel(
          data.provider?.includes('deepseek') ? 'DeepSeek 专业普拉提引擎' : '普拉提专业知识库（离线兜底）'
        );
      } else {
        setAiReply(data.error || '请稍后再试，或输入 300 字以内的普拉提问题。');
      }
    } catch {
      if (/代码|编程|政治|股票|天气|笑话|游戏/.test(q)) {
        setAiReply('我是你的专属普拉提教练，仅解答普拉提动作技巧、呼吸节奏、体态改善与课程编排相关问题。');
      } else {
        setAiReply(`【普拉提指导】针对「${q}」，建议先保持骨盆中立位与 4 秒吸气、6 秒呼气节奏，重点激活 ${selectedLesson.focusMuscles}。`);
      }
      setAiProviderLabel('本地普拉提专家兜底');
    } finally {
      setAiLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    localStorage.setItem('pilates_api_base', apiBase);
    setAuthStatus('登录中...');
    try {
      const res = await fetch(apiUrl('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginName, password: loginPass }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthStatus(data.error || '登录失败，请检查账号密码');
        return;
      }
      localStorage.setItem(`pilates_token_${BUILD_ROLE}`, data.token);
      localStorage.setItem(`pilates_user_${BUILD_ROLE}`, JSON.stringify(data.user));
      setToken(data.token);
      setUser(data.user);
      setAuthStatus('登录成功，已同步数据');
    } catch {
      setAuthStatus('连接服务器失败，请检查后端是否运行在 3001 端口');
    }
  };

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCourseTitle.trim() || !token) return;
    setCoachNotice('正在创建课程...');
    try {
      const res = await fetch(apiUrl('/api/coach/courses'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ title: newCourseTitle.trim(), description: newCourseDesc.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCoachNotice(data.error || '创建失败');
        return;
      }
      setNewCourseTitle('');
      setNewCourseDesc('');
      setCoachNotice('课程创建成功');
      loadCoachData(token);
    } catch {
      setCoachNotice('网络错误，请检查服务器连接');
    }
  };

  const handleUploadLessonVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadCourseId || !uploadFile || !token) {
      setCoachNotice('请选择课程和本地视频文件');
      return;
    }
    setCoachNotice('正在上传并加密转码视频...');
    try {
      const form = new FormData();
      form.append('title', uploadLessonTitle.trim() || uploadFile.name.replace(/\.[^.]+$/, ''));
      form.append('video', uploadFile);

      const res = await fetch(apiUrl(`/api/coach/courses/${uploadCourseId}/lessons`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setCoachNotice(data.error || '视频上传失败');
        return;
      }
      setUploadLessonTitle('');
      setUploadFile(null);
      setCoachNotice('视频上传成功！正在后台切片加密，完成后学生端即可观看');
      loadCoachData(token);
    } catch {
      setCoachNotice('上传失败，请检查网络与后端服务');
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStudentName.trim() || !token) return;
    setCoachNotice('正在创建学员...');
    try {
      const res = await fetch(apiUrl('/api/coach/students'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ username: newStudentName.trim(), password: newStudentPass }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCoachNotice(data.error || '创建学员失败');
        return;
      }
      setNewStudentName('');
      setCoachNotice('学员创建成功');
      loadCoachData(token);
    } catch {
      setCoachNotice('网络错误，请检查服务器连接');
    }
  };

  const handleEnroll = async () => {
    if (!enrollCourseId || !enrollStudentId || !token) return;
    setCoachNotice('正在分配课程权限...');
    try {
      const res = await fetch(apiUrl('/api/coach/enrollments'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ courseId: enrollCourseId, studentId: enrollStudentId }),
      });
      const data = await res.json();
      setCoachNotice(res.ok ? '课程授权成功' : data.error || '授权失败');
    } catch {
      setCoachNotice('网络错误');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(`pilates_token_${BUILD_ROLE}`);
    localStorage.removeItem(`pilates_user_${BUILD_ROLE}`);
    setToken('');
    setUser(null);
    setServerLessons([]);
    setCoachCourses([]);
    setCoachStudents([]);
    setAuthStatus('');
  };

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const weekDays = [
    { day: '周一', done: true, mins: '20m' },
    { day: '周二', done: true, mins: '30m' },
    { day: '周三', done: true, mins: '25m' },
    { day: '周四', today: true, mins: '30m' },
    { day: '周五', done: false, mins: '30m' },
    { day: '周六', done: false, mins: '40m' },
    { day: '周日', done: false, mins: '拉伸' },
  ];

  const isCoachApp = BUILD_ROLE === 'coach';

  return (
    <div className="pilates-shell">
      <div
        ref={stageRef}
        tabIndex={-1}
        className="tab-stage"
        style={{ position: 'relative', flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', outline: 'none' }}
      >
        {/* 1. 首页 */}
        {activeTab === 'home' && (
          <div className="no-scrollbar" style={{ flex: 1, padding: '18px 16px 104px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <img
                  src={assetUrl('logo.jpg')}
                  alt="Pilates Logo"
                  style={{ width: 44, height: 44, borderRadius: 999, objectFit: 'cover', border: '2px solid #ffffff', boxShadow: 'var(--shadow-sm)' }}
                />
                <div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', fontWeight: 500 }}>
                    {isCoachApp ? '教练工作台 · 老师端' : '早上好 · 学生端'}
                  </div>
                  <div style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-0.02em' }}>
                    {user ? user.username : isCoachApp ? '普拉提教练工作台' : '普拉提塑形日记'}
                  </div>
                </div>
              </div>
              <button
                onClick={() => switchTab('profile')}
                className="solid-card interactive-pill"
                style={{ width: 40, height: 40, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}
                aria-label="账户与管理"
              >
                {isCoachApp ? '⚙️' : '🔔'}
              </button>
            </div>

            {/* 7 天普拉提打卡条 */}
            <div className="glass-card" style={{ borderRadius: 24, padding: '14px 10px', display: 'flex', justifyContent: 'space-between', gap: 4 }}>
              {weekDays.map((item) => (
                <div key={item.day} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, flex: 1 }}>
                  <span style={{ fontSize: 11, fontWeight: item.today ? 700 : 500, color: item.today ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                    {item.day}
                  </span>
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 999,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 13,
                      fontWeight: 700,
                      background: item.today ? 'var(--accent-gradient)' : item.done ? 'var(--accent-dark)' : 'var(--surface-muted)',
                      color: item.today || item.done ? '#ffffff' : 'var(--text-muted)',
                      boxShadow: item.today ? '0 0 0 4px rgba(255, 107, 0, 0.2)' : 'none',
                    }}
                  >
                    {item.today ? '🔥' : item.done ? '✓' : '·'}
                  </div>
                  <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>{item.mins}</span>
                </div>
              ))}
            </div>

            {/* 智能教练提问胶囊条 */}
            <div onClick={() => switchTab('ai')} className="ask-ai-bar">
              <div className="ai-orb">✨</div>
              <span style={{ flex: 1, fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>
                {isCoachApp ? '向智能助手提问课程编排建议...' : '向智能教练咨询普拉提动作技巧...'}
              </span>
              <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>🎙️</span>
            </div>

            {/* 横幅卡片 */}
            <div
              className="reveal-card"
              style={{
                borderRadius: 26,
                padding: 20,
                background: 'linear-gradient(135deg, #1b2434 0%, #2c3e55 58%, #3c4f65 100%)',
                color: '#ffffff',
                boxShadow: 'var(--shadow-md)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <span style={{ alignSelf: 'flex-start', fontSize: 11, fontWeight: 600, padding: '4px 10px', borderRadius: 999, background: 'rgba(255,255,255,0.16)' }}>
                {isCoachApp ? '🎓 教练管理中心' : '✨ 智能私教'}
              </span>
              <div style={{ fontSize: 20, lineHeight: 1.3, fontWeight: 400 }}>
                {isCoachApp ? (
                  <>管理 <strong style={{ fontWeight: 800 }}>普拉提课程</strong>、上传视频与学员授权</>
                ) : (
                  <>你的 <strong style={{ fontWeight: 800 }}>专属普拉提计划</strong> 已准备就绪</>
                )}
              </div>
              <button
                onClick={() => switchTab(isCoachApp ? 'profile' : 'workouts')}
                className="interactive-pill"
                style={{ alignSelf: 'flex-start', background: 'var(--accent-gradient)', color: '#fff', border: 'none', borderRadius: 999, padding: '10px 18px', fontSize: 12, fontWeight: 700, boxShadow: '0 8px 18px rgba(255, 107, 0, 0.3)' }}
              >
                {isCoachApp ? '打开老师管理台' : '查看今日计划'}
              </button>
            </div>

            {/* 三色数据统计小卡 */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <div style={{ background: '#fef6e0', borderRadius: 20, padding: '12px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={{ width: 28, height: 28, borderRadius: 999, background: '#facc15', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>🔥</span>
                <div>
                  <span style={{ fontSize: 17, fontWeight: 800 }}>{isCoachApp ? coachCourses.length : 420}</span>
                  <span style={{ fontSize: 10, color: 'var(--text-secondary)', marginLeft: 3 }}>{isCoachApp ? '门课程' : '千卡'}</span>
                </div>
              </div>
              <div style={{ background: '#f1ebfe', borderRadius: 20, padding: '12px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={{ width: 28, height: 28, borderRadius: 999, background: '#c084fc', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>🧘</span>
                <div>
                  <span style={{ fontSize: 17, fontWeight: 800 }}>{isCoachApp ? coachStudents.length : '06'}</span>
                  <span style={{ fontSize: 10, color: 'var(--text-secondary)', marginLeft: 3 }}>{isCoachApp ? '位学员' : '节训练'}</span>
                </div>
              </div>
              <div style={{ background: '#e8f4fe', borderRadius: 20, padding: '12px 10px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span style={{ width: 28, height: 28, borderRadius: 999, background: '#60a5fa', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13 }}>⏱</span>
                <div>
                  <span style={{ fontSize: 17, fontWeight: 800 }}>2:30</span>
                  <span style={{ fontSize: 10, color: 'var(--text-secondary)', marginLeft: 3 }}>小时</span>
                </div>
              </div>
            </div>

            {/* 正在进行的训练 */}
            <div className="solid-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>🧘 推荐跟练课程</span>
                <button
                  onClick={() => startLesson(selectedLesson)}
                  className="interactive-pill"
                  style={{ background: '#ffffff', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)', borderRadius: 999, padding: '6px 14px', fontSize: 11, fontWeight: 700 }}
                >
                  立即开始
                </button>
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em' }}>
                {selectedLesson.durationMin}分 00秒
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{selectedLesson.focusMuscles}</div>
            </div>
          </div>
        )}

        {/* 2. 课程列表 */}
        {activeTab === 'workouts' && (
          <div className="no-scrollbar" style={{ flex: 1, padding: '18px 16px 104px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button
                onClick={() => switchTab('home')}
                className="solid-card interactive-pill"
                style={{ width: 38, height: 38, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}
              >
                ←
              </button>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>普拉提课程库</h2>
              <span style={{ width: 38 }} />
            </div>

            <div className="solid-card" style={{ display: 'flex', alignItems: 'center', gap: 8, borderRadius: 999, padding: '6px 14px', flexShrink: 0 }}>
              <span style={{ fontSize: 14 }}>🔍</span>
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="搜索普拉提课程、核心、肩颈..."
                style={{ flex: 1, border: 'none', background: 'transparent', padding: '6px 0', fontSize: 13, outline: 'none', color: 'var(--text-primary)' }}
              />
            </div>

            <div style={{ flexShrink: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 10 }}>
                今日 <strong style={{ fontWeight: 800 }}>推荐</strong> 普拉提
              </div>
              <div
                className="reveal-card"
                style={{
                  borderRadius: 26,
                  padding: 18,
                  background: selectedLesson.coverImage
                    ? `linear-gradient(180deg, rgba(17,24,39,0.22) 0%, rgba(17,24,39,0.78) 100%), url(${assetUrl(selectedLesson.coverImage)}) center/cover no-repeat`
                    : selectedLesson.accentGradient,
                  color: '#ffffff',
                  boxShadow: 'var(--shadow-md)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, padding: '4px 10px', borderRadius: 999, background: 'rgba(255,255,255,0.16)' }}>
                    {CATEGORY_LABELS[selectedLesson.category]}
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <span style={{ fontSize: 11, padding: '4px 10px', borderRadius: 999, background: 'rgba(255,255,255,0.16)' }}>
                      ⏱ {selectedLesson.durationMin} 分钟
                    </span>
                    <span style={{ fontSize: 11, padding: '4px 10px', borderRadius: 999, background: 'rgba(255,255,255,0.16)' }}>
                      🔁 {selectedLesson.sets} 组
                    </span>
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: 21, fontWeight: 800, lineHeight: 1.25 }}>{selectedLesson.title}</div>
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', marginTop: 4 }}>{selectedLesson.focusMuscles}</div>
                </div>

                <div
                  ref={swipeTrackRef}
                  className="swipe-track"
                  onPointerMove={handleSwipeMove}
                  onPointerUp={handleSwipeEnd}
                  onPointerCancel={handleSwipeEnd}
                >
                  <div
                    className={`swipe-thumb ${isSwiping ? 'is-dragging' : ''}`}
                    style={{ transform: `translateX(${swipeOffset}px)` }}
                    onPointerDown={handleSwipeDown}
                    role="button"
                    aria-label="滑动开始训练"
                  >
                    →
                  </div>
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#ffffff', paddingLeft: 24 }}>
                    向右滑动开始训练
                  </span>
                </div>
              </div>
            </div>

            <div className="no-scrollbar" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2, flexShrink: 0 }}>
              {(Object.keys(CATEGORY_LABELS) as PilatesCategory[]).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategory(cat)}
                  className="interactive-pill"
                  style={{
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    padding: '8px 16px',
                    borderRadius: 999,
                    border: 'none',
                    background: category === cat ? 'var(--accent-dark)' : '#ffffff',
                    color: category === cat ? '#ffffff' : 'var(--text-secondary)',
                    fontSize: 12,
                    fontWeight: 600,
                    boxShadow: 'var(--shadow-sm)',
                  }}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, flexShrink: 0 }}>
              {filteredLessons.map((lesson) => (
                <div
                  key={lesson.id}
                  onClick={() => startLesson(lesson)}
                  className="interactive-pill"
                  style={{
                    borderRadius: 22,
                    padding: 14,
                    minHeight: 148,
                    background: lesson.coverImage
                      ? `linear-gradient(180deg, rgba(17,24,39,0.16) 0%, rgba(17,24,39,0.82) 100%), url(${assetUrl(lesson.coverImage)}) center/cover no-repeat`
                      : lesson.accentGradient,
                    color: '#ffffff',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    boxShadow: 'var(--shadow-sm)',
                  }}
                >
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 10, padding: '3px 7px', borderRadius: 999, background: 'rgba(255,255,255,0.16)' }}>
                      ⏱ {lesson.durationMin}分钟
                    </span>
                    <span style={{ fontSize: 10, padding: '3px 7px', borderRadius: 999, background: 'rgba(255,255,255,0.16)' }}>
                      {lesson.level}
                    </span>
                  </div>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.3 }}>{lesson.title}</div>
                    <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.68)', marginTop: 4 }}>
                      {lesson.serverLessonId ? '🎬 点击观看视频' : '📹 暂无视频 · 点击跟练'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3. 跟练与呼吸节拍器 */}
        {activeTab === 'session' && (
          <div className="no-scrollbar" style={{ flex: 1, padding: '18px 16px 104px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button
                onClick={() => switchTab('workouts')}
                className="solid-card interactive-pill"
                style={{ width: 38, height: 38, borderRadius: 999, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16 }}
              >
                ←
              </button>
              <span style={{ fontSize: 14, fontWeight: 700 }}>{selectedLesson.title}</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-orange)' }}>{formatTimer(elapsedSec)}</span>
            </div>

            {/* 视频播放区：有视频直接播放，无视频明确提示待老师上传 */}
            {streamUrl ? (
              <div className="solid-card" style={{ overflow: 'hidden', borderRadius: 24, background: '#000' }}>
                <video ref={videoRef} controls playsInline style={{ width: '100%', maxHeight: 260, display: 'block' }} />
              </div>
            ) : (
              <div className="solid-card" style={{ padding: '22px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, textAlign: 'center', background: '#171b24', color: '#ffffff' }}>
                <div style={{ fontSize: 26 }}>🎬</div>
                <div style={{ fontSize: 14, fontWeight: 700 }}>暂无教学视频</div>
                <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', lineHeight: 1.5 }}>
                  {videoStatusMsg || '老师上传课程视频并转码完成后，点击即可直接播放'}
                </div>
              </div>
            )}

            <div className="glass-card reveal-card" style={{ borderRadius: 28, padding: '24px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
              <div className="breath-ring" style={{ transform: `scale(${sessionRunning ? breathPhase.scale : 1})` }}>
                <div style={{ fontSize: 28, fontWeight: 800, color: 'var(--text-primary)' }}>{formatTimer(elapsedSec)}</div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-orange)', marginTop: 6 }}>
                  {sessionRunning ? breathPhase.label : '准备开始普拉提呼吸'}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  onClick={() => setSessionRunning((v) => !v)}
                  className="interactive-pill"
                  style={{ background: 'var(--accent-gradient)', color: '#fff', border: 'none', borderRadius: 999, padding: '10px 24px', fontSize: 13, fontWeight: 700, boxShadow: '0 8px 18px rgba(255,107,0,0.28)' }}
                >
                  {sessionRunning ? '❚❚ 暂停跟练' : '▶ 开始呼吸跟练'}
                </button>
                <button
                  onClick={() => {
                    setSessionRunning(false);
                    setElapsedSec(0);
                  }}
                  className="solid-card interactive-pill"
                  style={{ borderRadius: 999, padding: '10px 16px', fontSize: 12, fontWeight: 600 }}
                >
                  重置
                </button>
              </div>
            </div>

            <div className="solid-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 14, fontWeight: 700 }}>动作要领 · {selectedLesson.focusMuscles}</div>
              {selectedLesson.cues.map((cue, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 8, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  <span style={{ color: 'var(--accent-orange)', fontWeight: 800 }}>0{idx + 1}</span>
                  <span>{cue}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. AI 普拉提教练 */}
        {activeTab === 'ai' && (
          <div className="no-scrollbar" style={{ flex: 1, padding: '18px 16px 104px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="ai-orb">✨</div>
              <div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>智能普拉提教练</h2>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{aiProviderLabel} · 仅答普拉提专业问题</div>
              </div>
            </div>

            <div className="glass-card reveal-card" style={{ borderRadius: 24, padding: 16, fontSize: 14, lineHeight: 1.65, color: 'var(--text-primary)', whiteSpace: 'pre-line' }}>
              {aiLoading ? 'DeepSeek 普拉提教练正在分析动作与呼吸要领...' : aiReply}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {['如何保持骨盆中立位？', '百次拍击怎么呼吸？', '做天鹅伸展腰酸怎么办？'].map((q) => (
                <button
                  key={q}
                  onClick={() => handleAskAi(q)}
                  className="solid-card interactive-pill"
                  style={{ borderRadius: 999, padding: '8px 14px', fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}
                >
                  {q}
                </button>
              ))}
            </div>

            <div className="solid-card" style={{ display: 'flex', gap: 8, padding: 8, borderRadius: 999 }}>
              <input
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAskAi()}
                placeholder="输入你的普拉提问题..."
                style={{ flex: 1, border: 'none', background: 'transparent', padding: '6px 10px', fontSize: 13, outline: 'none' }}
              />
              <button
                onClick={() => handleAskAi()}
                disabled={aiLoading}
                className="interactive-pill"
                style={{ background: 'var(--accent-gradient)', color: '#fff', border: 'none', borderRadius: 999, padding: '8px 16px', fontSize: 12, fontWeight: 700, opacity: aiLoading ? 0.65 : 1 }}
              >
                {aiLoading ? '思考中' : '发送'}
              </button>
            </div>

            <div className="solid-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
                DeepSeek 免费密钥配置（可选，未填自动启用专业兜底库）
              </div>
              <input
                type="password"
                value={deepseekKey}
                onChange={(e) => {
                  setDeepseekKey(e.target.value);
                  localStorage.setItem('pilates_deepseek_key', e.target.value);
                }}
                placeholder="填入 DeepSeek / 硅基流动免费 API Key（sk-...）"
                style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: '8px 12px', fontSize: 12 }}
              />
            </div>
          </div>
        )}

        {/* 5. 个人中心 / 老师管理工作台 */}
        {activeTab === 'profile' && (
          <div className="no-scrollbar" style={{ flex: 1, padding: '18px 16px 104px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>
              {isCoachApp ? '老师端工作台 · 课程与学员' : '学生端 · 课程同步'}
            </h2>

            {user ? (
              <>
                <div className="solid-card reveal-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>已登录：{user.username}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    身份：{user.role === 'coach' ? '普拉提教练' : '学员'}
                    {user.role === 'student' && ` · 已同步云端课时 ${serverLessons.length} 节`}
                  </div>
                  <button
                    onClick={handleLogout}
                    className="interactive-pill"
                    style={{ alignSelf: 'flex-start', background: 'var(--surface-muted)', color: 'var(--text-primary)', border: 'none', borderRadius: 999, padding: '8px 16px', fontSize: 12, fontWeight: 600 }}
                  >
                    退出登录
                  </button>
                </div>

                {user.role === 'coach' && (
                  <>
                    {coachNotice && (
                      <div className="glass-card" style={{ borderRadius: 16, padding: '10px 14px', fontSize: 12, color: 'var(--accent-orange)', fontWeight: 600 }}>
                        {coachNotice}
                      </div>
                    )}

                    <form onSubmit={handleCreateCourse} className="solid-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ fontSize: 14, fontWeight: 700 }}>1. 新建普拉提课程</div>
                      <input
                        value={newCourseTitle}
                        onChange={(e) => setNewCourseTitle(e.target.value)}
                        placeholder="课程名称（如：核心塑形 21 天）"
                        style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: '9px 12px', fontSize: 13 }}
                      />
                      <input
                        value={newCourseDesc}
                        onChange={(e) => setNewCourseDesc(e.target.value)}
                        placeholder="课程简介"
                        style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: '9px 12px', fontSize: 13 }}
                      />
                      <button
                        type="submit"
                        className="interactive-pill"
                        style={{ background: 'var(--accent-gradient)', color: '#fff', border: 'none', borderRadius: 999, padding: '10px 16px', fontSize: 12, fontWeight: 700 }}
                      >
                        创建课程
                      </button>
                    </form>

                    <form onSubmit={handleUploadLessonVideo} className="solid-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ fontSize: 14, fontWeight: 700 }}>2. 上传教学视频到课程</div>
                      <select
                        value={uploadCourseId}
                        onChange={(e) => setUploadCourseId(e.target.value)}
                        style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: '9px 12px', fontSize: 13 }}
                      >
                        {coachCourses.map((c) => (
                          <option key={c.id} value={c.id}>{c.title}</option>
                        ))}
                      </select>
                      <input
                        value={uploadLessonTitle}
                        onChange={(e) => setUploadLessonTitle(e.target.value)}
                        placeholder="课时名称（如：第1课 横向呼吸激活）"
                        style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: '9px 12px', fontSize: 13 }}
                      />
                      <input
                        type="file"
                        accept="video/*"
                        onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                        style={{ fontSize: 12, color: 'var(--text-secondary)' }}
                      />
                      <button
                        type="submit"
                        className="interactive-pill"
                        style={{ background: 'var(--accent-gradient)', color: '#fff', border: 'none', borderRadius: 999, padding: '10px 16px', fontSize: 12, fontWeight: 700 }}
                      >
                        上传并转码视频
                      </button>
                    </form>

                    <form onSubmit={handleCreateStudent} className="solid-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ fontSize: 14, fontWeight: 700 }}>3. 新增学员账号</div>
                      <input
                        value={newStudentName}
                        onChange={(e) => setNewStudentName(e.target.value)}
                        placeholder="学员用户名"
                        style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: '9px 12px', fontSize: 13 }}
                      />
                      <input
                        value={newStudentPass}
                        onChange={(e) => setNewStudentPass(e.target.value)}
                        placeholder="初始密码"
                        style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: '9px 12px', fontSize: 13 }}
                      />
                      <button
                        type="submit"
                        className="interactive-pill"
                        style={{ background: 'var(--accent-dark)', color: '#fff', border: 'none', borderRadius: 999, padding: '10px 16px', fontSize: 12, fontWeight: 700 }}
                      >
                        添加学员
                      </button>
                    </form>

                    <div className="solid-card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ fontSize: 14, fontWeight: 700 }}>4. 分配课程给学员</div>
                      <select
                        value={enrollCourseId}
                        onChange={(e) => setEnrollCourseId(e.target.value)}
                        style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: '9px 12px', fontSize: 13 }}
                      >
                        {coachCourses.map((c) => (
                          <option key={c.id} value={c.id}>{c.title}</option>
                        ))}
                      </select>
                      <select
                        value={enrollStudentId}
                        onChange={(e) => setEnrollStudentId(e.target.value)}
                        style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: '9px 12px', fontSize: 13 }}
                      >
                        {coachStudents.map((s) => (
                          <option key={s.id} value={s.id}>{s.username}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleEnroll}
                        className="interactive-pill"
                        style={{ background: 'var(--accent-gradient)', color: '#fff', border: 'none', borderRadius: 999, padding: '10px 16px', fontSize: 12, fontWeight: 700 }}
                      >
                        确认授权课程
                      </button>
                    </div>
                  </>
                )}
              </>
            ) : (
              <form onSubmit={handleLogin} className="solid-card reveal-card" style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 15, fontWeight: 700 }}>
                  {isCoachApp ? '登录普拉提老师账号' : '登录普拉提学生账号'}
                </div>
                <input
                  value={apiBase}
                  onChange={(e) => setApiBase(e.target.value)}
                  placeholder="服务器地址（模拟器默认 http://10.0.2.2:3001）"
                  style={{ border: '1px solid var(--border-subtle)', borderRadius: 14, padding: '10px 12px', fontSize: 12, color: 'var(--text-secondary)' }}
                />
                <input
                  value={loginName}
                  onChange={(e) => setLoginName(e.target.value)}
                  placeholder="用户名"
                  style={{ border: '1px solid var(--border-subtle)', borderRadius: 14, padding: '10px 12px', fontSize: 13 }}
                />
                <input
                  type="password"
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                  placeholder="密码"
                  style={{ border: '1px solid var(--border-subtle)', borderRadius: 14, padding: '10px 12px', fontSize: 13 }}
                />
                <button
                  type="submit"
                  className="interactive-pill"
                  style={{ background: 'var(--accent-dark)', color: '#fff', border: 'none', borderRadius: 999, padding: '11px 16px', fontSize: 13, fontWeight: 700 }}
                >
                  登录并同步数据
                </button>
                {authStatus && <div style={{ fontSize: 12, color: 'var(--accent-orange)' }}>{authStatus}</div>}
              </form>
            )}
          </div>
        )}
      </div>

      {/* 三段式底部悬浮药丸导航 */}
      <div className="floating-dock-wrap">
        <button
          onClick={() => switchTab('profile')}
          className={`dock-side-btn ${activeTab === 'profile' ? 'is-active' : ''}`}
          aria-label="个人中心"
        >
          {isCoachApp ? '🎓' : '👤'}
        </button>

        <nav className="floating-dock" aria-label="主导航">
          {[
            { id: 'home', label: '首页' },
            { id: 'workouts', label: '课程' },
            { id: 'session', label: '跟练' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => switchTab(tab.id as TabId)}
              className={`dock-tab-btn ${activeTab === tab.id ? 'is-active' : ''}`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <button
          onClick={() => switchTab('ai')}
          className={`dock-ai-fab ${activeTab === 'ai' ? 'is-active' : ''}`}
          aria-label="AI 普拉提教练"
        >
          ✨
        </button>
      </div>
    </div>
  );
}

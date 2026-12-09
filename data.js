// day: 0=月 1=火 2=水 3=木 4=金 / from, to: 時限（両端を含む）
// 東京科学大は 100分=1コマ で数える（公式の 1-2限 → from: 1, 5-8限 → from: 3, to: 4）
// status: "tentative" = 迷い中, "either" = どちらか一方
// ko: 韓国語表示のときに使う名前（ないものは日本語のまま出す）
// weather: 天気をとる地域（気象庁の府県予報のコード）。city はその表示名
const PEOPLE = [
  {
    id: "osaka",
    label: "阪大",
    school: "大阪大学 人間科学部",
    term: "2026年度 秋学期",
    city: "大阪",
    weather: { office: "270000", area: "270000" }, // 大阪府
    ko: { label: "오사카대", school: "오사카대학 인간과학부", term: "2026학년도 가을학기", city: "오사카" },
    periods: [
      { no: 1, start: "8:50", end: "10:20" },
      { no: 2, start: "10:30", end: "12:00" },
      { no: 3, start: "13:30", end: "15:00" },
      { no: 4, start: "15:10", end: "16:40" },
      { no: 5, start: "16:50", end: "18:20" },
    ],
    classes: [
      { day: 0, from: 3, to: 3, code: "010794", name: "教育工学", teacher: "西森 年寿", room: "本館33講義室", building: "本館", ko: { name: "교육공학", room: "본관 33강의실" } },
      { day: 0, from: 4, to: 4, code: "010742", name: "心理学統計法", teacher: "山本 倫生", room: "本館51講義室", building: "本館", ko: { name: "심리학 통계법", room: "본관 51강의실" } },
      { day: 1, from: 2, to: 2, code: "010739", name: "比較発達行動学（発達心理学）", teacher: "鹿子木 康弘", room: "本館51講義室", building: "本館", ko: { name: "비교 발달 행동학 (발달심리학)", room: "본관 51강의실" } },
      { day: 1, from: 3, to: 3, code: "010497", name: "生涯教育学", teacher: "北山 夕華", room: "東館303講義室", building: "東館", ko: { name: "평생교육학", room: "동관 303강의실" } },
      { day: 2, from: 2, to: 2, code: "010733", name: "社会・集団・家族心理学", teacher: "三浦 麻子", room: "CiDER新棟 203大会議室", building: "CiDER新棟", ko: { name: "사회·집단·가족 심리학", room: "CiDER 신관 203 대회의실" } },
      { day: 2, from: 3, to: 3, code: "010804", name: "基礎心理学（知覚・認知心理学）", teacher: "入戸野 宏", room: "東館303講義室", building: "東館", ko: { name: "기초 심리학 (지각·인지 심리학)", room: "동관 303강의실" } },
      { day: 3, from: 2, to: 2, code: "010734", name: "臨床死生学・老年行動学（福祉心理学）", teacher: "権藤 恭之", room: "本館41講義室", building: "本館", ko: { name: "임상 사생학·노년 행동학 (복지 심리학)", room: "본관 41강의실" } },
      { day: 4, from: 1, to: 1, code: "010749", name: "司法・犯罪心理学", teacher: "直原 康光", room: "本館51講義室", building: "本館", ko: { name: "사법·범죄 심리학", room: "본관 51강의실" } },
      { day: 4, from: 2, to: 2, code: "010752", name: "臨床心理学概論", teacher: "佐々木 淳", room: "東館207講義室", building: "東館", ko: { name: "임상심리학 개론", room: "동관 207강의실" } },
      { day: 4, from: 3, to: 5, code: "010755", name: "臨床教育学実験実習Ⅰ（心理的アセスメント）", teacher: "野村 晴夫", room: "東館106講義室", building: "東館", ko: { name: "임상교육학 실험실습 Ⅰ (심리 평가)", room: "동관 106강의실" } },
    ],
  },
  {
    id: "tokyo",
    label: "東工大",
    school: "東京科学大学 大岡山",
    term: "2026年度 4Q",
    city: "東京",
    weather: { office: "130000", area: "130010" }, // 東京都の東京地方
    ko: { label: "도쿄공대", school: "도쿄과학대학 오오카야마", term: "2026학년도 4Q", city: "도쿄" },
    periods: [
      { no: 1, start: "8:50", end: "10:30" },
      { no: 2, start: "10:45", end: "12:25" },
      { no: 3, start: "13:30", end: "15:10" },
      { no: 4, start: "15:25", end: "17:05" },
      { no: 5, start: "17:15", end: "18:55" },
    ],
    classes: [
      { day: 0, from: 2, to: 2, code: "LAH.C301", name: "教養卒論 20", room: "WL2-201", building: "西講義棟2", ko: { name: "교양 졸업논문 20" } },
      { day: 1, from: 1, to: 2, code: "MEC.M333", name: "宇宙開発工学", room: "I3-107", building: "石川台3号館", ko: { name: "우주개발공학" } },
      { day: 1, from: 3, to: 4, code: "MEC.Q324", name: "メカトロデザイン PJ", teacher: "各 教員", room: "I3-201A", building: "石川台3号館", ko: { name: "메카트로 디자인 PJ", teacher: "각 교원" } },
      { day: 2, from: 1, to: 1, code: "LAL.K354", name: "韓国語4", room: "M-B43", building: "本館B1F", ko: { name: "한국어 4" } },
      { day: 4, from: 1, to: 1, code: "MEC.L312", name: "ソフトマテリアル工学", room: "I3-107", building: "石川台3号館", ko: { name: "소프트 머티리얼 공학" } },
      { day: 4, from: 2, to: 2, code: "MEC.L332", name: "機器の設計と脳科学", room: "I3-203", building: "石川台3号館", ko: { name: "기기 설계와 뇌과학" } },
      { day: 4, from: 3, to: 4, code: "MEC.Q324", name: "メカトロデザイン PJ", teacher: "各 教員", room: "I3-201A", building: "石川台3号館", ko: { name: "메카트로 디자인 PJ", teacher: "각 교원" } },
    ],
  }
];

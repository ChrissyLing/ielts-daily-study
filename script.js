const { createApp, ref, computed, onMounted, watch } = Vue;

const DAILY_COUNTS = {
  listening: 20,
  reading: 20,
  writing: 20,
  speaking: 20,
};

const CATEGORIES = [
  { key: "listening", label: "听力", labelEn: "Listening", icon: "🎧" },
  { key: "reading", label: "阅读", labelEn: "Reading", icon: "📖" },
  { key: "writing", label: "写作", labelEn: "Writing", icon: "✍️" },
  { key: "speaking", label: "口语", labelEn: "Speaking", icon: "🗣️" },
];

const TOPIC_FILTERS = [
  { key: "all", label: "全部" },
  { key: "Part 1", label: "Part 1" },
  { key: "Part 2", label: "Part 2" },
];

function getDayIndex(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor(start.getTime() / 86400000);
}

function formatDate(offset) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
}

function normalizeTopic(raw) {
  if (typeof raw === "string") {
    const part = raw.includes("Part 2") ? "Part 2" : "Part 1";
    const tagMatch = raw.match(/· (必考|新题|保留)/);
    return {
      part,
      tag: tagMatch ? tagMatch[1] : "",
      titleEn: raw.replace(/^【[^】]+】/, "").trim(),
      titleZh: "",
      summary: "",
      questions: [],
      cueCard: "",
      part3: [],
      tips: "",
      keywords: [],
    };
  }
  return raw;
}

function normalizeEntry(item) {
  if (typeof item === "string") {
    return { word: item, pos: "", meaning: "", examReason: "", mistake: "" };
  }
  return item;
}

const STORAGE_STATUS = "ielts-word-status";
const STORAGE_NOTEBOOK = "ielts-unknown-book";

function wordKey(category, word) {
  return `${category}::${word}`;
}

function pickWords(pool, count, offset) {
  if (!pool || pool.length === 0) return [];
  const start = ((offset * count) % pool.length + pool.length) % pool.length;
  const result = [];
  for (let i = 0; i < count; i++) {
    result.push(normalizeEntry(pool[(start + i) % pool.length]));
  }
  return result;
}

createApp({
  setup() {
    const loading = ref(true);
    const error = ref("");
    const data = ref({ season: "", topics: [] });
    const words = ref({});
    const topicFilter = ref("all");
    const topicIndex = ref(0);
    const activeWordTab = ref("listening");
    const wordCategoryOffsets = ref({
      listening: 0,
      reading: 0,
      writing: 0,
      speaking: 0,
    });
    const playingKey = ref("");
    const wordStatus = ref({});
    const unknownBook = ref([]);

    const baseDayIndex = getDayIndex(new Date());

    const topicFormattedDate = computed(() => formatDate(0));
    const wordFormattedDate = computed(() => formatDate(0));

    const seasonLabel = computed(() => data.value.season || "2026年5-8月");

    const allTopics = computed(() =>
      (data.value.topics || []).map(normalizeTopic)
    );

    const filteredTopics = computed(() => {
      if (topicFilter.value === "all") return allTopics.value;
      return allTopics.value.filter((t) => t.part === topicFilter.value);
    });

    const currentTopic = computed(() => {
      const list = filteredTopics.value;
      if (!list.length) return null;
      const idx =
        ((topicIndex.value % list.length) + list.length) % list.length;
      return list[idx];
    });

    const topicPositionLabel = computed(() => {
      const list = filteredTopics.value;
      if (!list.length) return "0 / 0";
      const idx =
        ((topicIndex.value % list.length) + list.length) % list.length;
      return `${idx + 1} / ${list.length}`;
    });

    const activeCategory = computed(() => {
      if (activeWordTab.value === "notebook") return null;
      return CATEGORIES.find((c) => c.key === activeWordTab.value);
    });

    const unknownBookCount = computed(() => unknownBook.value.length);

    const currentCategoryWords = computed(() => {
      const key = activeWordTab.value;
      const pool = words.value[key] || [];
      const offset =
        baseDayIndex + (wordCategoryOffsets.value[key] || 0);
      return pickWords(pool, DAILY_COUNTS[key], offset);
    });

    const currentCategoryBankSize = computed(() => {
      return (words.value[activeWordTab.value] || []).length;
    });

    const wordSetLabel = computed(() => {
      const off = wordCategoryOffsets.value[activeWordTab.value] || 0;
      return off === 0 ? "今日默认" : `第 ${off + 1} 组`;
    });

    const totalWordBank = computed(() =>
      Object.values(words.value).reduce(
        (sum, list) => sum + (list?.length || 0),
        0
      )
    );

    function syncTopicIndexFromDay() {
      const list = filteredTopics.value;
      if (!list.length) return;
      const globalIndex =
        ((baseDayIndex % allTopics.value.length) + allTopics.value.length) %
        allTopics.value.length;
      const globalTopic = allTopics.value[globalIndex];
      const localIndex = list.findIndex(
        (t) =>
          t.titleEn === globalTopic.titleEn && t.part === globalTopic.part
      );
      topicIndex.value = localIndex >= 0 ? localIndex : 0;
    }

    watch(topicFilter, () => syncTopicIndexFromDay());

    function loadWordProgress() {
      try {
        const statusRaw = localStorage.getItem(STORAGE_STATUS);
        wordStatus.value = statusRaw ? JSON.parse(statusRaw) : {};
        const bookRaw = localStorage.getItem(STORAGE_NOTEBOOK);
        unknownBook.value = bookRaw ? JSON.parse(bookRaw) : [];
      } catch {
        wordStatus.value = {};
        unknownBook.value = [];
      }
    }

    function saveWordProgress() {
      localStorage.setItem(STORAGE_STATUS, JSON.stringify(wordStatus.value));
      localStorage.setItem(STORAGE_NOTEBOOK, JSON.stringify(unknownBook.value));
    }

    function getWordStatus(category, word) {
      return wordStatus.value[wordKey(category, word)] || null;
    }

    function markWord(category, entry, status) {
      const key = wordKey(category, entry.word);
      wordStatus.value = { ...wordStatus.value, [key]: status };

      if (status === "unknown") {
        if (!unknownBook.value.some((w) => w.key === key)) {
          const cat = CATEGORIES.find((c) => c.key === category);
          unknownBook.value = [
            ...unknownBook.value,
            {
              key,
              category,
              categoryLabel: cat ? cat.label : category,
              word: entry.word,
              pos: entry.pos,
              meaning: entry.meaning,
              examReason: entry.examReason,
              mistake: entry.mistake,
              savedAt: new Date().toISOString(),
            },
          ];
        }
      } else {
        unknownBook.value = unknownBook.value.filter((w) => w.key !== key);
      }
      saveWordProgress();
    }

    function exportUnknownBook() {
      if (!unknownBook.value.length) return;
      const blob = new Blob([JSON.stringify(unknownBook.value, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ielts-unknown-book-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }

    function clearUnknownBook() {
      if (!unknownBook.value.length) return;
      if (!confirm("确定清空生词本？此操作不可恢复。")) return;
      unknownBook.value = [];
      const nextStatus = { ...wordStatus.value };
      Object.keys(nextStatus).forEach((k) => {
        if (nextStatus[k] === "unknown") delete nextStatus[k];
      });
      wordStatus.value = nextStatus;
      saveWordProgress();
    }

    async function loadData() {
      loading.value = true;
      error.value = "";
      try {
        const [topicRes, wordRes] = await Promise.all([
          fetch("./data.json"),
          fetch("./words.json"),
        ]);
        if (!topicRes.ok) {
          throw new Error(`无法加载 data.json（HTTP ${topicRes.status}）`);
        }
        if (!wordRes.ok) {
          throw new Error(`无法加载 words.json（HTTP ${wordRes.status}）`);
        }
        data.value = await topicRes.json();
        words.value = await wordRes.json();
        syncTopicIndexFromDay();
      } catch (err) {
        error.value =
          err.message ||
          "加载失败。请通过 Python http.server 或 Live Server 运行，不要直接打开 HTML 文件。";
      } finally {
        loading.value = false;
      }
    }

    function speakFallback(text) {
      if (!("speechSynthesis" in window)) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "en-GB";
      utterance.rate = 0.92;
      window.speechSynthesis.speak(utterance);
    }

    async function playWord(entry, key) {
      const text = entry.word;
      const playId = key + text;
      playingKey.value = playId;

      const apiWord = text.split(/[\s/]/)[0].replace(/[^a-zA-Z'-]/g, "");
      if (apiWord) {
        try {
          const res = await fetch(
            `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(apiWord)}`
          );
          if (res.ok) {
            const payload = await res.json();
            const audioUrl = payload[0]?.phonetics?.find(
              (p) => p.audio
            )?.audio;
            if (audioUrl) {
              const audio = new Audio(audioUrl);
              audio.onended = () => {
                if (playingKey.value === playId) playingKey.value = "";
              };
              await audio.play();
              return;
            }
          }
        } catch (_) {
          /* fallback below */
        }
      }

      speakFallback(text);
      setTimeout(() => {
        if (playingKey.value === playId) playingKey.value = "";
      }, Math.min(text.length * 120, 4000));
    }

    function prevTopic() {
      const len = filteredTopics.value.length;
      if (!len) return;
      topicIndex.value = (topicIndex.value - 1 + len) % len;
    }

    function nextTopic() {
      const len = filteredTopics.value.length;
      if (!len) return;
      topicIndex.value = (topicIndex.value + 1) % len;
    }

    function prevWordSet() {
      wordCategoryOffsets.value[activeWordTab.value] -= 1;
    }

    function nextWordSet() {
      wordCategoryOffsets.value[activeWordTab.value] += 1;
    }

    onMounted(() => {
      loadWordProgress();
      loadData();
    });

    return {
      loading,
      error,
      data,
      seasonLabel,
      categories: CATEGORIES,
      topicFilters: TOPIC_FILTERS,
      topicFilter,
      currentTopic,
      topicFormattedDate,
      wordFormattedDate,
      topicPositionLabel,
      activeWordTab,
      activeCategory,
      currentCategoryWords,
      currentCategoryBankSize,
      wordSetLabel,
      totalWordBank,
      unknownBook,
      unknownBookCount,
      playingKey,
      loadData,
      playWord,
      getWordStatus,
      markWord,
      exportUnknownBook,
      clearUnknownBook,
      prevTopic,
      nextTopic,
      prevWordSet,
      nextWordSet,
    };
  },
}).mount("#app");

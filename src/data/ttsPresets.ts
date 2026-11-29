import type {
  SampleScript,
  SpeakingStylePreset,
  VoiceOption,
} from "../types/tts";

export const VOICE_OPTIONS: VoiceOption[] = [
  // Suara Anak & Kartun
  {
    id: "Leda",
    name: "Leda",
    gender: "female",
    category: "kids",
    character: "Anak Manis & Polos",
    description:
      "Vokal bernada tinggi yang muda, manis, dan polos — paling pas untuk suara anak-anak atau tokoh kartun ceria.",
    bestFor: "Tokoh anak-anak, dongeng, animasi ceria, karakter peri",
    isKidsCartoon: true,
  },
  {
    id: "Zephyr",
    name: "Zephyr",
    gender: "female",
    category: "kids",
    character: "Anak Lincah & Cerah",
    description:
      "Suara bernada tinggi yang cerah, bersemangat, dan penuh rasa ingin tahu untuk karakter animasi aktif.",
    bestFor: "Maskot kartun, dialog anak aktif, edukasi anak",
    isKidsCartoon: true,
  },
  {
    id: "Laomedeia",
    name: "Laomedeia",
    gender: "female",
    category: "kids",
    character: "Kartun & Ekspresif",
    description:
      "Intonasi enerjik, ceria, dan ekspresif dengan dinamika hidup untuk dubbing adegan kartun seru.",
    bestFor: "Dubbing kartun, cerita fantasi anak, iklan mainan",
    isKidsCartoon: true,
  },

  // Suara Cewek (Lembut & Bercerita)
  {
    id: "Vindemiatrix",
    name: "Vindemiatrix",
    gender: "female",
    category: "female",
    character: "Lembut & Halus",
    description:
      "Vokal wanita yang sangat lembut, teduh, dan penuh kehangatan seolah sedang bercerita dari hati.",
    bestFor: "Cerita kehidupan, renungan, curahan hati, narasi puitis",
    isSoftStory: true,
  },
  {
    id: "Sulafat",
    name: "Sulafat",
    gender: "female",
    category: "female",
    character: "Hangat & Menenangkan",
    description:
      "Nada suara wanita yang nyaman, ramah, dan meneduhkan hati seperti pendengar setia.",
    bestFor: "Kisah inspiratif, audiobook, podcast santai",
    isSoftStory: true,
  },
  {
    id: "Achernar",
    name: "Achernar",
    gender: "female",
    category: "female",
    character: "Teduh & Pelan",
    description:
      "Suara wanita yang ringan, jernih, dan halus dengan pembawaan tenang tanpa terburu-buru.",
    bestFor: "Cerita malam, refleksi diri, monolog lembut",
    isSoftStory: true,
  },
  {
    id: "Aoede",
    name: "Aoede",
    gender: "female",
    category: "female",
    character: "Mengalir & Akrab",
    description:
      "Intonasi wanita yang santai, natural, dan terasa akrab seperti teman lama bercerita.",
    bestFor: "Catatan harian, vlog santai, cerita keseharian",
  },

  // Suara Cowok (Lembut & Bercerita + Pilihan Lain)
  {
    id: "Achird",
    name: "Achird",
    gender: "male",
    category: "male",
    character: "Ramah & Lembut",
    description:
      "Vokal pria yang bersahabat, hangat, dan tutur katanya halus saat mengisahkan cerita hidup.",
    bestFor: "Cerita kehidupan, podcast refleksi, obrolan tulus",
    isSoftStory: true,
  },
  {
    id: "Algieba",
    name: "Algieba",
    gender: "male",
    category: "male",
    character: "Halus & Teduh",
    description:
      "Suara pria bernada rendah-menengah yang mulus, tenang, dan menenangkan pikiran.",
    bestFor: "Narasi kehidupan mendalam, audiobook, renungan malam",
    isSoftStory: true,
  },
  {
    id: "Enceladus",
    name: "Enceladus",
    gender: "male",
    category: "male",
    character: "Lembut & Intim",
    description:
      "Pembawaan suara pria yang pelan, berbisik hangat, dan dekat seperti bercerita berdua.",
    bestFor: "Monolog malam, cerita menyentuh, kata-kata penenang",
    isSoftStory: true,
  },
  {
    id: "Orus",
    name: "Orus",
    gender: "male",
    category: "male",
    character: "Hangat & Natural",
    description:
      "Nada suara pria dewasa yang ramah, jernih, dan luwes seperti obrolan sehari-hari.",
    bestFor: "Narasi santai, konten edukasi, explainer",
  },
  {
    id: "Puck",
    name: "Puck",
    gender: "male",
    category: "male",
    character: "Lincah & Ekspresif",
    description:
      "Intonasi dinamis dan usil dengan artikulasi ringan; cocok juga untuk tokoh kartun anak laki-laki saat memakai gaya Kartun.",
    bestFor: "Vlog, sapaan interaktif, tokoh kartun cowok lincah",
    isKidsCartoon: true,
  },
  {
    id: "Charon",
    name: "Charon",
    gender: "male",
    category: "male",
    character: "Dalam & Berwibawa",
    description:
      "Timbre berat yang tenang dan mantap, memberi kesan serius namun tetap alami.",
    bestFor: "Dokumenter, berita, audiobook",
  },
  {
    id: "Fenrir",
    name: "Fenrir",
    gender: "male",
    category: "male",
    character: "Tegas & Bertenaga",
    description:
      "Vokal kuat dan penuh keyakinan dengan penekanan kata yang jelas dan hidup.",
    bestFor: "Presentasi, iklan layanan, pengumuman",
  },
];

export const SPEAKING_STYLES: SpeakingStylePreset[] = [
  {
    id: "soft-life-story",
    label: "Cerita Kehidupan (Halus)",
    shortDesc:
      "Bertutur lembut, pelan, dan menyentuh seperti mengisahkan perjalanan hidup.",
    promptStyle:
      "Soft, gentle, heartfelt Indonesian storytelling voice. Speak slowly and tenderly with delicate emotional warmth, soothing natural breathing pauses, and an intimate reflective tone as if quietly sharing life stories from the heart.",
  },
  {
    id: "kids-playful",
    label: "Anak-Anak (Polos & Ceria)",
    shortDesc:
      "Suara ringan, polos, tinggi, dan ceria seperti anak-anak yang bersemangat.",
    promptStyle:
      "Playful, innocent, youthful child-like Indonesian voice with a bright higher pitch, wide-eyed curiosity, bouncy cute rhythm, and cheerful childish excitement suitable for children stories or young cartoon characters.",
  },
  {
    id: "cartoon-character",
    label: "Karakter Kartun (Ekspresif)",
    shortDesc:
      "Ekspresif, lincah, dan penuh emosi untuk dubbing animasi & kartun.",
    promptStyle:
      "Expressive, animated, high-energy Indonesian cartoon character voiceover. Playful comedic timing, lively pitch variations, exaggerated fun emotion, and crisp theatrical delivery for animation dubbing.",
  },
  {
    id: "warm-storyteller",
    label: "Ramah & Bercerita",
    shortDesc: "Intonasi hangat dan engaging untuk narasi atau cerita.",
    promptStyle:
      "Warm, engaging Indonesian storyteller, friendly inflection, clear articulation with natural pauses between sentences.",
  },
  {
    id: "natural-casual",
    label: "Natural & Santai",
    shortDesc: "Mengalir wajar seperti berbicara langsung dengan teman.",
    promptStyle:
      "Natural conversational Indonesian, relaxed pacing, warm everyday tone, authentic phrasing without sounding robotic or overly formal.",
  },
  {
    id: "calm-deep",
    label: "Tenang & Mendalam",
    shortDesc: "Tempo lebih pelan dan teduh untuk renungan atau dokumenter.",
    promptStyle:
      "Calm, composed, thoughtful Indonesian narrator, unhurried steady rhythm, gentle breathing pauses, soothing low-key warmth.",
  },
  {
    id: "clear-presenter",
    label: "Jelas & Profesional",
    shortDesc: "Artikulasi tegas dan rapi untuk berita atau presentasi.",
    promptStyle:
      "Clear, articulate Indonesian broadcast presenter, steady confident pace, crisp consonants, natural studio poise.",
  },
];

export const SAMPLE_SCRIPTS: SampleScript[] = [
  {
    id: "kisah-cewek",
    label: "Kisah Hidup (Cewek)",
    recommendedVoice: "Vindemiatrix",
    recommendedStyleId: "soft-life-story",
    text: "Pernah nggak kamu duduk diam di sore hari, lalu sadar betapa jauhnya langkah yang sudah kamu tempuh sejauh ini? Kadang hidup memang tidak berjalan secepat yang kita harapkan. Ada hari-hari yang melelahkan, ada juga doa yang masih menunggu waktu. Tapi pelan-pelan, kamu tetap bertahan sampai hari ini, dan itu sudah cukup luar biasa.",
  },
  {
    id: "kisah-cowok",
    label: "Kisah Hidup (Cowok)",
    recommendedVoice: "Achird",
    recommendedStyleId: "soft-life-story",
    text: "Semakin dewasa, kita mulai belajar bahwa kebahagiaan ternyata sering bersembunyi di hal-hal yang sederhana. Pulang dengan tenang setelah hari yang panjang, secangkir teh hangat di meja, dan hati yang mulai berdamai dengan masa lalu. Tidak apa-apa kalau langkahmu pelan, yang penting kamu tetap jujur pada dirimu sendiri.",
  },
  {
    id: "kartun-anak",
    label: "Kartun & Anak",
    recommendedVoice: "Leda",
    recommendedStyleId: "kids-playful",
    text: "Wah, lihat itu! <gasp> Ada pelangi besar di atas bukit! Ayo cepat kita lari ke sana sebelum awannya lewat! <laughs> Hari ini pasti jadi petualangan paling seru sedunia!",
  },
  {
    id: "kartun-aksi",
    label: "Kartun Kocak",
    recommendedVoice: "Puck",
    recommendedStyleId: "cartoon-character",
    text: "Haha, kalian nggak bakal bisa nangkap aku! <laughs> Aku sudah siapin roket super cepat buatan sendiri! Siap meluncur dalam tiga... dua... satu... wuuush!",
  },
  {
    id: "santai",
    label: "Obrolan Santai",
    recommendedVoice: "Orus",
    recommendedStyleId: "natural-casual",
    text: "Halo semuanya, selamat datang kembali di catatan pagi hari ini. Sebelum mulai beraktivitas, yuk tarik napas sebentar dan siapkan secangkir kopi hangat. Kadang, hal-hal kecil yang kita lakukan dengan tenang justru bikin hari terasa jauh lebih ringan.",
  },
];

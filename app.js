(() => {
  const SESSION_KEY = "podcast_studio_session_uid";
  const LANG_KEY = "podcast_studio_lang";
  const CHAT_KEY = "podcast_studio_messages_v1";
  const DB_NAME = "PodcastStudioRecordingsDB";
  const STORE_NAME = "recordings";

  const I18N = {
    fa: {
      appName: "استودیو پادکست",
      membersSub: "یاسین • مبین • سورنا",
      phoneLabel: "شماره موبایل",
      phonePlaceholder: "09xxxxxxxxx",
      passLabel: "رمز عبور",
      passPlaceholder: "رمز عبور را وارد کنید",
      signIn: "ورود به استودیو",
      invalidLogin: "شماره موبایل یا رمز عبور اشتباه است.",
      logout: "خروج",
      connecting: "در حال اتصال...",
      online: "آنلاین",
      offline: "آفلاین",
      reconnecting: "در حال اتصال مجدد...",
      inCall: "در تماس صوتی",
      tabMembers: "استودیو و اعضا",
      tabRecordings: "ضبط‌شده‌ها",
      roomTitle: "اتاق اصلی پادکست",
      membersSection: "اعضا",
      uploadAudio: "آپلود فایل صوتی",
      joinCall: "📞 ورود به تماس صوتی",
      leaveCall: "✕ قطع تماس",
      callActiveBanner: "تماس صوتی در حال برگزاری است",
      joinNow: "پیوستن",
      mute: "🎤 بی‌صدا",
      unmute: "🔇 وصل صدا",
      recordingLabel: "⏺ در حال ضبط:",
      saveRestartRec: "💾 ذخیره و ضبط جدید",
      sendAudioTitle: "ارسال فایل صوتی در چت",
      msgPlaceholder: "پیام خود را بنویسید...",
      youSuffix: "(شما)",
      onlineCount: (c, t) => `${c} از ${t} آنلاین`,
      headerConnected: (c) => `${c} عضو متصل هستند`,
      waitingPeers: "در انتظار اتصال دوستان...",
      noRecordings: "هنوز صدایی ضبط نشده. وارد تماس صوتی شوید یا فایل صوتی آپلود کنید.",
      download: "دانلود",
      delete: "حذف",
      sessionTitle: (t) => `ضبط پادکست (${t})`,
      uploadedLabel: "آپلود شده",
      audioLabel: "فایل صوتی",
      micError: "برای تماس صوتی دسترسی به میکروفون لازم است.",
      switchBtn: "English",
      switchShort: "EN"
    },
    en: {
      appName: "Podcast Studio",
      membersSub: "Yasin • Mobin • Sorena",
      phoneLabel: "Phone Number",
      phonePlaceholder: "09xxxxxxxxx",
      passLabel: "Password",
      passPlaceholder: "Enter password",
      signIn: "Sign In",
      invalidLogin: "Invalid phone number or password.",
      logout: "Logout",
      connecting: "Connecting...",
      online: "Online",
      offline: "Offline",
      reconnecting: "Reconnecting...",
      inCall: "In voice call",
      tabMembers: "Studio & Members",
      tabRecordings: "Recordings",
      roomTitle: "Main Podcast Room",
      membersSection: "MEMBERS",
      uploadAudio: "Upload Audio",
      joinCall: "📞 Join Voice Call",
      leaveCall: "✕ Leave Call",
      callActiveBanner: "Voice call is active",
      joinNow: "Join Now",
      mute: "🎤 Mute",
      unmute: "🔇 Unmute",
      recordingLabel: "⏺ Recording:",
      saveRestartRec: "💾 Save & Restart Rec",
      sendAudioTitle: "Send audio file to chat",
      msgPlaceholder: "Write a message...",
      youSuffix: "(You)",
      onlineCount: (c, t) => `${c} / ${t} online`,
      headerConnected: (c) => `${c} members connected`,
      waitingPeers: "Waiting for peers...",
      noRecordings: "No recordings saved yet. Join a voice call or upload an audio file.",
      download: "Download",
      delete: "Delete",
      sessionTitle: (t) => `Podcast Session (${t})`,
      uploadedLabel: "Uploaded",
      audioLabel: "Audio",
      micError: "Microphone permission is required for voice calls.",
      switchBtn: "فارسی",
      switchShort: "فا"
    }
  };

  let currentLang = localStorage.getItem(LANG_KEY) || "fa";
  let connState = "connecting";
  let currentUser = null;
  let peer = null;
  let peerRetryTimer = null;
  let heartbeatTimer = null;
  let dataConns = {};
  let connectingPeers = new Set();
  let mediaConns = {};
  let remoteStreams = {};
  let mixedStreamIds = new Set();
  let onlinePeers = new Set();
  let inCallPeers = new Set();

  let localStream = null;
  let audioCtx = null;
  let mixDest = null;
  let mediaRecorder = null;
  let recChunks = [];
  let isMuted = false;
  let inCall = false;
  let recStartTime = 0;
  let recTimerInterval = null;
  let analyserMap = {};
  let speakLoopId = null;
  let db = null;

  const $ = (id) => document.getElementById(id);

  function t(key) {
    return I18N[currentLang][key];
  }

  function displayName(u) {
    return currentLang === "fa" ? u.nameFa : u.nameEn;
  }

  function displayAvatar(u) {
    return currentLang === "fa" ? u.avatarFa : u.avatarEn;
  }

  function toEnglishDigits(str) {
    return String(str || "")
      .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  }

  function normalizePhone(val) {
    return toEnglishDigits(val).replace(/[\s\-()]/g, "").replace(/^\+98/, "0");
  }

  function peerIdFor(userId) {
    return `${window.APP_CONFIG.roomPrefix}-${userId}`;
  }

  function userById(userId) {
    return window.APP_CONFIG.users.find((u) => u.id === userId);
  }

  function formatTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString(currentLang === "fa" ? "fa-IR" : "en-US", {
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatDuration(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(Math.floor(sec % 60)).padStart(2, "0");
    return `${m}:${s}`;
  }

  function applyLanguage(lang) {
    currentLang = lang === "en" ? "en" : "fa";
    localStorage.setItem(LANG_KEY, currentLang);
    document.documentElement.lang = currentLang;
    document.documentElement.dir = currentLang === "fa" ? "rtl" : "ltr";
    document.title = t("appName");

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const val = t(el.dataset.i18n);
      if (typeof val === "string") el.textContent = val;
    });

    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const val = t(el.dataset.i18nPlaceholder);
      if (typeof val === "string") el.placeholder = val;
    });

    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const val = t(el.dataset.i18nTitle);
      if (typeof val === "string") el.title = val;
    });

    $("langToggleLogin").textContent = t("switchBtn");
    $("langToggleApp").textContent = t("switchShort");
    $("muteBtn").textContent = isMuted ? t("unmute") : t("mute");
    $("connStatus").textContent = t(connState);

    if (currentUser) {
      $("meAvatar").textContent = displayAvatar(currentUser);
      $("meName").textContent = displayName(currentUser);
      renderMembers();
      renderMessages();
      if (inCall) renderCallParticipants();
      if (db) renderRecordings();
    }
  }

  function toggleLanguage() {
    applyLanguage(currentLang === "fa" ? "en" : "fa");
  }

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => {
        db = req.result;
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  function saveRecordingToDB(rec) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(rec);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function getAllRecordings() {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result.sort((a, b) => b.createdAt - a.createdAt));
      req.onerror = () => reject(req.error);
    });
  }

  function deleteRecordingFromDB(id) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function loadMessages() {
    try {
      return JSON.parse(localStorage.getItem(CHAT_KEY) || "[]");
    } catch {
      return [];
    }
  }

  function saveMessage(msg) {
    const list = loadMessages();
    if (list.some((m) => m.id === msg.id)) return false;
    list.push(msg);
    list.sort((a, b) => a.time - b.time);
    localStorage.setItem(CHAT_KEY, JSON.stringify(list.slice(-300)));
    return true;
  }

  function mergeHistory(messages) {
    if (!Array.isArray(messages) || !messages.length) return;
    const list = loadMessages();
    const seen = new Set(list.map((m) => m.id));
    let added = false;
    for (const m of messages) {
      if (m && m.id && !seen.has(m.id)) {
        list.push(m);
        seen.add(m.id);
        added = true;
      }
    }
    if (added) {
      list.sort((a, b) => a.time - b.time);
      localStorage.setItem(CHAT_KEY, JSON.stringify(list.slice(-300)));
      renderMessages();
    }
  }

  function renderMessages() {
    const container = $("chatMessages");
    container.innerHTML = "";
    for (const msg of loadMessages()) {
      appendMessageElement(msg);
    }
    container.scrollTop = container.scrollHeight;
  }

  function appendMessageElement(msg) {
    const container = $("chatMessages");
    const isMe = msg.senderId === currentUser.id;
    const senderUser = userById(msg.senderId);
    const bubble = document.createElement("div");
    bubble.className = `msg-bubble ${isMe ? "outgoing" : "incoming"}`;

    const sender = document.createElement("div");
    sender.className = "msg-sender";
    sender.textContent = senderUser ? displayName(senderUser) : msg.senderName;
    bubble.appendChild(sender);

    if (msg.text) {
      const textEl = document.createElement("div");
      textEl.dir = "auto";
      textEl.textContent = msg.text;
      bubble.appendChild(textEl);
    }

    if (msg.audioDataUrl) {
      const label = document.createElement("div");
      label.style.fontSize = "12px";
      label.style.marginTop = "4px";
      label.textContent = `🎵 ${msg.fileName || t("audioLabel")}`;
      bubble.appendChild(label);

      const audio = document.createElement("audio");
      audio.controls = true;
      audio.src = msg.audioDataUrl;
      bubble.appendChild(audio);
    }

    const time = document.createElement("div");
    time.className = "msg-time";
    time.textContent = `${formatTime(msg.time)}${isMe ? " ✓✓" : ""}`;
    bubble.appendChild(time);

    container.appendChild(bubble);
    container.scrollTop = container.scrollHeight;
  }

  function broadcastData(payload) {
    Object.values(dataConns).forEach((conn) => {
      if (conn && conn.open) {
        try {
          conn.send(payload);
        } catch {}
      }
    });
  }

  function renderMembers() {
    const list = $("memberList");
    list.innerHTML = "";
    let count = 0;

    for (const u of window.APP_CONFIG.users) {
      const isOnline = u.id === currentUser.id || onlinePeers.has(u.id);
      if (isOnline) count++;

      const row = document.createElement("div");
      row.className = "member-row";

      const left = document.createElement("div");
      left.className = "member-left";

      const av = document.createElement("div");
      av.className = "avatar";
      av.style.background = u.color;
      av.textContent = displayAvatar(u);

      const info = document.createElement("div");
      const nameEl = document.createElement("div");
      nameEl.style.fontWeight = "600";
      nameEl.style.fontSize = "14px";
      nameEl.textContent = u.id === currentUser.id ? `${displayName(u)} ${t("youSuffix")}` : displayName(u);

      const subEl = document.createElement("div");
      subEl.style.fontSize = "11px";
      subEl.style.color = "#6b5e85";
      subEl.textContent = inCallPeers.has(u.id) ? t("inCall") : isOnline ? t("online") : t("offline");

      info.appendChild(nameEl);
      info.appendChild(subEl);
      left.appendChild(av);
      left.appendChild(info);

      const dot = document.createElement("div");
      dot.className = `dot ${isOnline ? "online" : ""}`;

      row.appendChild(left);
      row.appendChild(dot);
      list.appendChild(row);
    }

    $("onlineCount").textContent = t("onlineCount")(count, window.APP_CONFIG.users.length);
    $("headerSub").textContent = count > 1 ? t("headerConnected")(count) : t("waitingPeers");
  }

  function renderCallParticipants() {
    const container = $("callParticipants");
    container.innerHTML = "";
    for (const uid of inCallPeers) {
      const u = userById(uid);
      if (!u) continue;
      const tile = document.createElement("div");
      tile.className = "participant-tile";
      tile.id = `tile-${uid}`;

      const av = document.createElement("div");
      av.className = "avatar";
      av.style.background = u.color;
      av.style.width = "50px";
      av.style.height = "50px";
      av.textContent = displayAvatar(u);

      const name = document.createElement("div");
      name.className = "participant-name";
      name.textContent = uid === currentUser.id ? `${displayName(u)} ${t("youSuffix")}` : displayName(u);

      tile.appendChild(av);
      tile.appendChild(name);
      container.appendChild(tile);
    }
  }

  async function renderRecordings() {
    const list = $("recordingsList");
    list.innerHTML = "";
    const recs = await getAllRecordings();

    if (!recs.length) {
      const empty = document.createElement("div");
      empty.style.fontSize = "13px";
      empty.style.color = "#6b5e85";
      empty.style.textAlign = "center";
      empty.style.padding = "20px 8px";
      empty.textContent = t("noRecordings");
      list.appendChild(empty);
      return;
    }

    for (const rec of recs) {
      const card = document.createElement("div");
      card.className = "rec-card";

      const title = document.createElement("div");
      title.className = "rec-title";
      title.textContent = rec.title;

      const meta = document.createElement("div");
      meta.className = "rec-meta";
      const dateStr = new Date(rec.createdAt).toLocaleString(currentLang === "fa" ? "fa-IR" : "en-US");
      meta.textContent = `${dateStr} • ${rec.duration || t("audioLabel")}`;

      const url = URL.createObjectURL(rec.blob);
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.src = url;

      const btns = document.createElement("div");
      btns.className = "rec-btns";

      const dlBtn = document.createElement("button");
      dlBtn.className = "btn-dl";
      dlBtn.textContent = t("download");
      dlBtn.onclick = () => {
        const a = document.createElement("a");
        a.href = url;
        const ext = (rec.mimeType || "").includes("mp3") ? "mp3" : (rec.mimeType || "").includes("wav") ? "wav" : "webm";
        a.download = `podcast_${rec.createdAt}.${ext}`;
        a.click();
      };

      const delBtn = document.createElement("button");
      delBtn.className = "btn-del";
      delBtn.textContent = t("delete");
      delBtn.onclick = async () => {
        await deleteRecordingFromDB(rec.id);
        renderRecordings();
      };

      btns.appendChild(dlBtn);
      btns.appendChild(delBtn);

      card.appendChild(title);
      card.appendChild(meta);
      card.appendChild(audio);
      card.appendChild(btns);
      list.appendChild(card);
    }
  }

  function updateCallBanner() {
    const othersInCall = [...inCallPeers].some((uid) => uid !== currentUser.id);
    if (othersInCall && !inCall) {
      $("incomingCallBanner").classList.remove("hidden");
    } else {
      $("incomingCallBanner").classList.add("hidden");
    }
  }

  function ensureCallWithPeer(remoteUid) {
    if (!inCall || !localStream || !peer || peer.destroyed || peer.disconnected) return;
    if (remoteUid === currentUser.id) return;
    if (mediaConns[remoteUid] && mediaConns[remoteUid].open) return;
    if (currentUser.id < remoteUid) {
      try {
        const call = peer.call(peerIdFor(remoteUid), localStream);
        if (call) bindMediaCall(call, remoteUid);
      } catch {}
    }
  }

  function closeMediaWithPeer(remoteUid) {
    const call = mediaConns[remoteUid];
    if (call) {
      delete mediaConns[remoteUid];
      try {
        call.close();
      } catch {}
    }
    delete remoteStreams[remoteUid];
    delete analyserMap[remoteUid];
    const audioEl = $(`audio-${remoteUid}`);
    if (audioEl) audioEl.remove();
  }

  function setupDataConnection(conn, remoteUid) {
    if (dataConns[remoteUid] && dataConns[remoteUid].open && dataConns[remoteUid] !== conn) {
      const old = dataConns[remoteUid];
      dataConns[remoteUid] = conn;
      try {
        old.close();
      } catch {}
    } else {
      dataConns[remoteUid] = conn;
    }

    conn.on("open", () => {
      if (dataConns[remoteUid] !== conn) return;
      connectingPeers.delete(remoteUid);
      onlinePeers.add(remoteUid);
      renderMembers();
      try {
        conn.send({ type: "hello", inCall });
        conn.send({ type: "sync_history", messages: loadMessages().slice(-50) });
      } catch {}
    });

    conn.on("data", (data) => {
      if (!data || !data.type) return;
      onlinePeers.add(remoteUid);

      if (data.type === "hello" || data.type === "ping") {
        if (data.inCall) {
          inCallPeers.add(remoteUid);
          if (inCall) ensureCallWithPeer(remoteUid);
        } else {
          inCallPeers.delete(remoteUid);
          closeMediaWithPeer(remoteUid);
        }
        updateCallBanner();
        renderMembers();
        if (inCall) renderCallParticipants();
      } else if (data.type === "sync_history") {
        mergeHistory(data.messages);
      } else if (data.type === "chat") {
        if (saveMessage(data.msg)) {
          appendMessageElement(data.msg);
        }
      } else if (data.type === "call_state") {
        if (data.inCall) {
          inCallPeers.add(remoteUid);
          if (inCall) ensureCallWithPeer(remoteUid);
        } else {
          inCallPeers.delete(remoteUid);
          closeMediaWithPeer(remoteUid);
        }
        updateCallBanner();
        renderMembers();
        if (inCall) renderCallParticipants();
      } else if (data.type === "bye") {
        onlinePeers.delete(remoteUid);
        inCallPeers.delete(remoteUid);
        closeMediaWithPeer(remoteUid);
        if (dataConns[remoteUid] === conn) delete dataConns[remoteUid];
        updateCallBanner();
        renderMembers();
        if (inCall) renderCallParticipants();
      }
    });

    const handleDisconnect = () => {
      connectingPeers.delete(remoteUid);
      if (dataConns[remoteUid] !== conn) return;
      delete dataConns[remoteUid];
      onlinePeers.delete(remoteUid);
      inCallPeers.delete(remoteUid);
      closeMediaWithPeer(remoteUid);
      updateCallBanner();
      renderMembers();
      if (inCall) renderCallParticipants();
    };

    conn.on("close", handleDisconnect);
    conn.on("error", handleDisconnect);
  }

  function connectToOtherPeers() {
    if (!peer || peer.destroyed || peer.disconnected) return;
    for (const u of window.APP_CONFIG.users) {
      if (u.id === currentUser.id) continue;
      if (dataConns[u.id] && dataConns[u.id].open) continue;
      if (connectingPeers.has(u.id)) continue;
      if (currentUser.id > u.id && onlinePeers.has(u.id)) continue;

      connectingPeers.add(u.id);
      setTimeout(() => connectingPeers.delete(u.id), 6000);

      try {
        const conn = peer.connect(peerIdFor(u.id), { reliable: true });
        setupDataConnection(conn, u.id);
      } catch {
        connectingPeers.delete(u.id);
      }
    }
  }

  function initPeer() {
    clearTimeout(peerRetryTimer);
    clearInterval(heartbeatTimer);

    if (peer && !peer.destroyed) {
      try {
        peer.destroy();
      } catch {}
    }

    connState = "connecting";
    $("connStatus").textContent = t(connState);

    const myPeerId = peerIdFor(currentUser.id);
    peer = new Peer(myPeerId, {
      debug: 0,
      config: {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
          { urls: "stun:stun2.l.google.com:19302" },
          { urls: "stun:stun3.l.google.com:19302" },
          { urls: "stun:stun4.l.google.com:19302" }
        ]
      }
    });

    peer.on("open", () => {
      connState = "online";
      $("connStatus").textContent = t(connState);
      connectToOtherPeers();
      clearInterval(heartbeatTimer);
      heartbeatTimer = setInterval(() => {
        broadcastData({ type: "ping", inCall });
        connectToOtherPeers();
      }, 4000);
    });

    peer.on("connection", (conn) => {
      const remoteUid = conn.peer.replace(`${window.APP_CONFIG.roomPrefix}-`, "");
      setupDataConnection(conn, remoteUid);
    });

    peer.on("call", (call) => {
      const remoteUid = call.peer.replace(`${window.APP_CONFIG.roomPrefix}-`, "");
      inCallPeers.add(remoteUid);
      if (inCall && localStream) {
        call.answer(localStream);
        bindMediaCall(call, remoteUid);
      } else {
        updateCallBanner();
        renderMembers();
      }
    });

    peer.on("disconnected", () => {
      connState = "reconnecting";
      $("connStatus").textContent = t(connState);
      if (peer && !peer.destroyed) {
        try {
          peer.reconnect();
        } catch {}
      }
    });

    peer.on("error", (err) => {
      if (err && err.type === "peer-unavailable") {
        const match = String(err.message || "").match(new RegExp(`${window.APP_CONFIG.roomPrefix}-([a-z0-9]+)`));
        if (match && match[1]) connectingPeers.delete(match[1]);
        return;
      }
      if (err && err.type === "unavailable-id") {
        connState = "reconnecting";
        $("connStatus").textContent = t(connState);
        clearTimeout(peerRetryTimer);
        peerRetryTimer = setTimeout(() => initPeer(), 3000);
        return;
      }
      connState = "reconnecting";
      $("connStatus").textContent = t(connState);
    });
  }

  function attachAnalyser(uid, stream) {
    if (!audioCtx) return;
    try {
      const src = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      analyserMap[uid] = analyser;
    } catch {}
  }

  function startSpeakingLoop() {
    const data = new Uint8Array(128);
    function tick() {
      if (!inCall) return;
      for (const [uid, analyser] of Object.entries(analyserMap)) {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        const tile = $(`tile-${uid}`);
        if (tile) tile.classList.toggle("speaking", avg > 18);
      }
      speakLoopId = requestAnimationFrame(tick);
    }
    tick();
  }

  function bindMediaCall(call, remoteUid) {
    if (mediaConns[remoteUid] && mediaConns[remoteUid] !== call) {
      const old = mediaConns[remoteUid];
      mediaConns[remoteUid] = call;
      try {
        old.close();
      } catch {}
    } else {
      mediaConns[remoteUid] = call;
    }

    call.on("stream", (stream) => {
      if (mediaConns[remoteUid] !== call) return;
      remoteStreams[remoteUid] = stream;
      inCallPeers.add(remoteUid);
      renderMembers();
      renderCallParticipants();

      let audioEl = $(`audio-${remoteUid}`);
      if (!audioEl) {
        audioEl = document.createElement("audio");
        audioEl.id = `audio-${remoteUid}`;
        audioEl.autoplay = true;
        audioEl.playsInline = true;
        $("audioContainer").appendChild(audioEl);
      }
      audioEl.srcObject = stream;
      audioEl.play().catch(() => {});

      if (audioCtx && mixDest && !mixedStreamIds.has(stream.id)) {
        mixedStreamIds.add(stream.id);
        const remoteSrc = audioCtx.createMediaStreamSource(stream);
        remoteSrc.connect(mixDest);
      }
      attachAnalyser(remoteUid, stream);
    });

    const handleCallEnd = () => {
      if (mediaConns[remoteUid] !== call) return;
      delete mediaConns[remoteUid];
      delete remoteStreams[remoteUid];
      delete analyserMap[remoteUid];
      const audioEl = $(`audio-${remoteUid}`);
      if (audioEl) audioEl.remove();
      renderMembers();
      if (inCall) renderCallParticipants();
    };

    call.on("close", handleCallEnd);
    call.on("error", handleCallEnd);
  }

  function startRecorder() {
    if (!mixDest) return;
    recChunks = [];
    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : "audio/webm";
    mediaRecorder = new MediaRecorder(mixDest.stream, { mimeType: mime });

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recChunks.push(e.data);
    };

    mediaRecorder.onstop = async () => {
      if (!recChunks.length) return;
      const blob = new Blob(recChunks, { type: mime });
      const elapsed = Math.max(1, Math.floor((Date.now() - recStartTime) / 1000));
      const stamp = formatTime(Date.now());
      await saveRecordingToDB({
        id: `rec-${Date.now()}`,
        title: t("sessionTitle")(stamp),
        createdAt: Date.now(),
        duration: formatDuration(elapsed),
        mimeType: mime,
        blob
      });
      renderRecordings();
    };

    mediaRecorder.start(1000);
    recStartTime = Date.now();
    clearInterval(recTimerInterval);
    recTimerInterval = setInterval(() => {
      const sec = Math.floor((Date.now() - recStartTime) / 1000);
      $("recTimer").textContent = formatDuration(sec);
    }, 1000);
  }

  function stopRecorder() {
    clearInterval(recTimerInterval);
    $("recTimer").textContent = "00:00";
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
  }

  async function joinCall() {
    if (inCall) return;
    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
    } catch {
      alert(t("micError"));
      return;
    }

    inCall = true;
    isMuted = false;
    mixedStreamIds.clear();
    inCallPeers.add(currentUser.id);

    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") {
      await audioCtx.resume().catch(() => {});
    }
    mixDest = audioCtx.createMediaStreamDestination();
    const localSrc = audioCtx.createMediaStreamSource(localStream);
    localSrc.connect(mixDest);
    attachAnalyser(currentUser.id, localStream);

    $("incomingCallBanner").classList.add("hidden");
    $("joinCallBtn").classList.add("hidden");
    $("leaveCallBtn").classList.remove("hidden");
    $("callStage").classList.remove("hidden");
    $("muteBtn").classList.remove("muted");
    $("muteBtn").textContent = t("mute");

    renderMembers();
    renderCallParticipants();
    startSpeakingLoop();
    startRecorder();

    broadcastData({ type: "call_state", inCall: true });

    for (const uid of inCallPeers) {
      if (uid !== currentUser.id) ensureCallWithPeer(uid);
    }
  }

  function leaveCall() {
    if (!inCall) return;
    inCall = false;
    stopRecorder();
    cancelAnimationFrame(speakLoopId);

    Object.keys(mediaConns).forEach((uid) => closeMediaWithPeer(uid));
    mixedStreamIds.clear();
    $("audioContainer").innerHTML = "";

    if (localStream) {
      localStream.getTracks().forEach((tr) => tr.stop());
      localStream = null;
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
      mixDest = null;
    }

    inCallPeers.delete(currentUser.id);
    broadcastData({ type: "call_state", inCall: false });

    $("joinCallBtn").classList.remove("hidden");
    $("leaveCallBtn").classList.add("hidden");
    $("callStage").classList.add("hidden");
    updateCallBanner();
    renderMembers();
  }

  function startApp(user) {
    currentUser = user;
    $("langScreen").classList.add("hidden");
    $("loginScreen").classList.add("hidden");
    $("appShell").classList.remove("hidden");

    $("meAvatar").textContent = displayAvatar(user);
    $("meAvatar").style.background = user.color;
    $("meName").textContent = displayName(user);
    $("connStatus").textContent = t(connState);

    renderMembers();
    renderMessages();
    renderRecordings();
    initPeer();
  }

  function proceedAfterLangPick() {
    $("langScreen").classList.add("hidden");
    const savedId = localStorage.getItem(SESSION_KEY);
    if (savedId) {
      const user = userById(savedId);
      if (user) {
        startApp(user);
        return;
      }
    }
    $("loginScreen").classList.remove("hidden");
  }

  function setupEvents() {
    window.addEventListener("beforeunload", () => {
      try {
        broadcastData({ type: "bye" });
        if (peer && !peer.destroyed) peer.destroy();
      } catch {}
    });

    window.addEventListener("storage", (e) => {
      if (e.key === CHAT_KEY && currentUser) renderMessages();
    });

    $("pickFaBtn").addEventListener("click", () => {
      applyLanguage("fa");
      proceedAfterLangPick();
    });

    $("pickEnBtn").addEventListener("click", () => {
      applyLanguage("en");
      proceedAfterLangPick();
    });

    $("langToggleLogin").addEventListener("click", toggleLanguage);
    $("langToggleApp").addEventListener("click", toggleLanguage);

    $("loginForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const phone = normalizePhone($("phoneInput").value);
      const pass = $("passInput").value;
      const found = window.APP_CONFIG.users.find(
        (u) => u.phones.some((p) => normalizePhone(p) === phone) && u.pass === pass
      );
      if (!found) {
        $("loginError").textContent = t("invalidLogin");
        return;
      }
      localStorage.setItem(SESSION_KEY, found.id);
      $("loginError").textContent = "";
      startApp(found);
    });

    $("logoutBtn").addEventListener("click", () => {
      leaveCall();
      broadcastData({ type: "bye" });
      if (peer && !peer.destroyed) peer.destroy();
      localStorage.removeItem(SESSION_KEY);
      location.reload();
    });

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));
        btn.classList.add("active");
        $(`${btn.dataset.tab}Tab`).classList.add("active");
      });
    });

    function sendTextMessage() {
      const input = $("msgInput");
      const text = input.value.trim();
      if (!text) return;
      const msg = {
        id: `${currentUser.id}-${Date.now()}`,
        senderId: currentUser.id,
        senderName: displayName(currentUser),
        text,
        time: Date.now()
      };
      input.value = "";
      saveMessage(msg);
      appendMessageElement(msg);
      broadcastData({ type: "chat", msg });
    }

    $("sendBtn").addEventListener("click", sendTextMessage);
    $("msgInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") sendTextMessage();
    });

    $("chatFileInput").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const msg = {
          id: `${currentUser.id}-${Date.now()}`,
          senderId: currentUser.id,
          senderName: displayName(currentUser),
          fileName: file.name,
          audioDataUrl: reader.result,
          time: Date.now()
        };
        saveMessage(msg);
        appendMessageElement(msg);
        broadcastData({ type: "chat", msg });
      };
      reader.readAsDataURL(file);
      e.target.value = "";
    });

    $("uploadRecInput").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      await saveRecordingToDB({
        id: `up-${Date.now()}`,
        title: file.name,
        createdAt: Date.now(),
        duration: t("uploadedLabel"),
        mimeType: file.type || "audio/webm",
        blob: file
      });
      renderRecordings();
      e.target.value = "";
    });

    $("joinCallBtn").addEventListener("click", joinCall);
    $("acceptCallBtn").addEventListener("click", joinCall);
    $("leaveCallBtn").addEventListener("click", leaveCall);

    $("muteBtn").addEventListener("click", () => {
      if (!localStream) return;
      isMuted = !isMuted;
      localStream.getAudioTracks().forEach((tr) => (tr.enabled = !isMuted));
      $("muteBtn").classList.toggle("muted", isMuted);
      $("muteBtn").textContent = isMuted ? t("unmute") : t("mute");
    });

    $("saveSnapshotBtn").addEventListener("click", () => {
      if (!inCall) return;
      stopRecorder();
      setTimeout(() => {
        if (inCall) startRecorder();
      }, 300);
    });
  }

  async function boot() {
    await openDB();
    setupEvents();

    const savedLang = localStorage.getItem(LANG_KEY);
    if (!savedLang) {
      applyLanguage("fa");
      $("langScreen").classList.remove("hidden");
      return;
    }

    applyLanguage(savedLang);
    proceedAfterLangPick();
  }

  boot();
})();

"use strict";
const SafetyChecks = (() => {
  const REQUEST = /\b(?:send|share|reply|enter|provide|give|type|submit|confirm|verify)\b|पठाउनु|पठाउन|दिनु|दिनुहोस्|हाल्नु|लेख्नु|शेयर|साझा|पुष्टि|प्रमाणित/iu;
  const SECRET = /\b(?:otp|pin|password|passcode|verification code|security code|bank details|card number|one[- ]time code)\b|ओटीपी|पासवर्ड|पिन नम्बर|प्रमाणीकरण कोड|कार्ड नम्बर/iu;
  const URGENT = /\b(?:immediately|urgent|final warning|act now|last chance|within \d+ (?:minutes?|hours?)|account (?:will be )?(?:blocked|suspended|closed))\b|तुरुन्त|तत्काल|अन्तिम चेतावनी|खाता बन्द|खाता रोक्का/iu;
  const PAYMENT = /\b(?:pay(?:ment)?(?: a| the)? (?:fee|deposit)|processing fee|registration fee|delivery fee|send money|wire transfer|gift cards?|advance payment|crypto wallet)\b|शुल्क तिर्न|रकम पठाउनु|अग्रिम भुक्तानी|डेलिभरी शुल्क/iu;
  const PRIZE = /\b(?:you (?:have )?won|claim (?:your )?(?:prize|reward)|selected for a prize|guaranteed returns|easy money|work from home and earn)\b|पुरस्कार जित|लटरी|इनाम जित|पक्का नाफा/iu;
  const DOWNLOAD = /\b(?:install|download|open the attachment)\b|डाउनलोड|इन्स्टल|स्थापना गर्नु/iu;
  const REMOTE = /\b(?:anydesk|teamviewer|remote access|screen shar(?:e|ing)|apk)\b|स्क्रिन शेयर|दूर पहुँच/iu;
  const ADVICE = /\b(?:never|do not|don't|must not|should not|should never)\s+(?:\w+\s+){0,3}$/iu;
  const SHORTENERS = new Set(["bit.ly","tinyurl.com","t.co","cutt.ly","rb.gy","is.gd","shorturl.at","ow.ly","rebrand.ly"]);
  const WEB_URL = /(?:[a-z][a-z\d+.-]*:\/\/|www\.)[^\s<>"`{}]+/giu;
  const BARE_URL = /(?:^|[\s(])((?:[\w-]+\.)+[a-z]{2,}(?:\/[^\s<>"`{}]*)?)/giu;
  const SINGLE_URL = /^(?:[a-z][a-z\d+.-]*:\/\/[^\s]+|(?:www\.)?(?:[\w-]+\.)+[\w-]+(?:[/:?#][^\s]*)?)$/iu;
  const trimURL = text => text.replace(/[),.!?;।\]]+$/u, "");

  function requestedSecret(text) {
    return text.split(/[.!?;।\n]+/u).some(sentence => {
      if (!SECRET.test(sentence)) return false;
      const match = REQUEST.exec(sentence);
      return match !== null && !ADVICE.test(sentence.slice(0, match.index)) &&
        !/नपठाउनु|नदिनु|साझा नगर्नु/u.test(sentence);
    });
  }

  function inspectURL(value) {
    const cleaned = trimURL(value.trim());
    if (!cleaned || !SINGLE_URL.test(cleaned)) return null;
    let url;
    try {
      url = new URL(/^[a-z][a-z\d+.-]*:\/\//iu.test(cleaned) ? cleaned : "https://" + cleaned);
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase().replace(/\.$/u, "");
    if (!host) return null;
    const flags = [];
    if (!["https:", "http:"].includes(url.protocol)) flags.push("scheme");
    if (url.username || url.password) flags.push("userinfo");
    if (SHORTENERS.has(host.replace(/^www\./u, ""))) flags.push("short");
    if (host.startsWith("[") || /^\d+(?:\.\d+){3}$/u.test(host)) flags.push("ip");
    if (/(?:^|\.)xn--/u.test(host)) flags.push("unicode");
    if (url.protocol === "http:") flags.push("http");
    return {host, flags};
  }

  function analyze(input, mode) {
    const value = input.trim().slice(0, 6000);
    if (!value) return {error:"empty"};
    const candidates = mode === "link" ? [value] :
      [...value.matchAll(WEB_URL)].map(match => match[0]).concat(
        [...value.matchAll(BARE_URL)].map(match => match[1]));
    const links = new Map();
    for (const candidate of candidates.slice(0, 30)) {
      const link = inspectURL(candidate);
      if (link) {
        const previous = links.get(link.host);
        links.set(link.host, {host:link.host, flags:[...new Set([...(previous?.flags ?? []), ...link.flags])]});
      }
    }
    if (mode === "link" && !links.size) return {error:"badLink"};
    const flags = new Set();
    if (mode === "message") {
      if (requestedSecret(value)) flags.add("secret");
      if (PAYMENT.test(value)) flags.add("payment");
      if (DOWNLOAD.test(value) && REMOTE.test(value)) flags.add("remote");
      if (PRIZE.test(value)) flags.add("prize");
      if (URGENT.test(value)) flags.add("urgent");
    }
    for (const link of links.values()) for (const flag of link.flags) flags.add(flag);
    if (links.size) flags.add("link");
    const strong = ["secret","payment","remote","userinfo","scheme"].some(flag => flags.has(flag));
    return {level:strong ? "stop" : flags.size ? "verify" : "none",
            flags:[...flags], hosts:[...links.keys()]};
  }

  return {analyze};
})();
if (typeof module !== "undefined") module.exports = SafetyChecks;

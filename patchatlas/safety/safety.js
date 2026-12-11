"use strict";
const $ = id => document.getElementById(id);
const copy = {
  en: {
    language:"Language", title:"Is this message a scam?", lead:"Check an unexpected message or link for warning signs before you reply, tap, or pay.",
    checkTitle:"What did you receive?", checkType:"Check type", message:"Message", link:"Link",
    pasteMessage:"Paste the message text", pasteLink:"Paste one link", check:"Check message", checkLink:"Check link",
    privacy:"Checked on this device. Leave out passwords, codes, and personal details.",
    example:"Try an example", clear:"Clear", nextTitle:"What to do next",
    safeOne:"Pause before replying or opening a link.",
    safeTwo:"Open the company’s app or website yourself, or call a number you already trust.",
    safeThree:"If you can’t verify it, use Report junk or Report phishing in your app.",
    already:"I already clicked, shared details, or paid",
    clicked:"If you only opened the link, close it. If you downloaded anything, run a security scan.",
    shared:"If you shared a password, change it in the real app or website, change it anywhere you reused it, and turn on two-step verification.",
    paid:"If you sent money or shared card details, contact your bank or payment provider right away using a number you already trust.",
    limits:"This check spots common warning signs. It cannot verify the sender or certify a link.",
    guidance:"FTC phishing guidance", developer:"Developer project", workbench:"Developer workbench", references:"Reference links",
    empty:"Paste a message or a link first.", badLink:"Paste one complete website address, such as https://example.org.",
    stop:"Pause before acting", verify:"Verify this independently", none:"No common warning signs found",
    stopText:"Keep your money and personal details private until you confirm the request through a trusted channel.",
    verifyText:"If this was unexpected, use the sender’s official app, website, or a number you already trust to check it.",
    noneText:"An unexpected message can still be a scam. Check with the sender before following a request that involves money or personal details.",
    hosts:"Visible website address", secret:"The message appears to ask for a password, code, PIN, or payment details.",
    payment:"The message mentions sending money, paying a fee, or using gift cards.",
    remote:"The message mentions downloading a remote-access tool or installing an app file.",
    prize:"The message promises a prize, easy money, or a guaranteed return.",
    urgent:"The message pressures you to act quickly.",
    scheme:"This address uses a format other than a normal web link.",
    userinfo:"The link puts text before an @ symbol. The address shown above is the destination written in the link.",
    short:"A shortened link hides the final destination.",
    ip:"The link uses a numeric address instead of a website name.",
    unicode:"The address contains an internationalized name. Check the spelling against the official site.",
    http:"This link uses an unencrypted web address.",
    linkFlag:"The address is shown as text. Redirects and the destination page have not been checked.",
    messageDemo:"Final warning: Your account will be suspended within 30 minutes. Send your OTP to verify your account. Visit https://account-help.example/verify.",
    linkDemo:"https://bank-notice.example@secure-check.example/sign-in",
  },
  ne: {
    language:"भाषा", title:"यो सन्देश ठगी हो कि?", lead:"जवाफ दिनु, लिंक खोल्नु वा पैसा पठाउनुअघि अप्रत्याशित सन्देश वा लिंकमा ठगीका संकेत छन् कि जाँच गर्नुहोस्।",
    checkTitle:"तपाईंले के पाउनुभयो?", checkType:"जाँचको प्रकार", message:"सन्देश", link:"लिंक",
    pasteMessage:"सन्देशको पाठ यहाँ राख्नुहोस्", pasteLink:"एउटा लिंक यहाँ राख्नुहोस्", check:"सन्देश जाँच गर्नुहोस्", checkLink:"लिंक जाँच गर्नुहोस्",
    privacy:"जाँच यही उपकरणमा हुन्छ। पासवर्ड, कोड र व्यक्तिगत विवरण नराख्नुहोस्।",
    example:"उदाहरण हेर्नुहोस्", clear:"मेटाउनुहोस्", nextTitle:"अब के गर्ने?",
    safeOne:"जवाफ दिन वा लिंक खोल्न हतार नगर्नुहोस्।",
    safeTwo:"संस्थाको आधिकारिक एप वा वेबसाइट आफैँ खोल्नुहोस्, वा पहिल्यै विश्वास गरेको नम्बरमा फोन गर्नुहोस्।",
    safeThree:"पुष्टि गर्न सक्नुभएन भने आफ्नो एपमा ‘Report junk’ वा ‘Report phishing’ प्रयोग गर्नुहोस्।",
    already:"मैले लिंक खोलेँ, विवरण दिएँ वा पैसा पठाएँ",
    clicked:"लिंक मात्र खोलेको भए बन्द गर्नुहोस्। केही डाउनलोड गरेको भए उपकरणमा सुरक्षा जाँच चलाउनुहोस्।",
    shared:"पासवर्ड दिनुभएको छ भने आधिकारिक एप वा वेबसाइटबाट फेर्नुहोस्। उही पासवर्ड प्रयोग भएका अरू खातामा पनि फेर्नुहोस् र दुई चरणको प्रमाणीकरण खोल्नुहोस्।",
    paid:"पैसा पठाउनुभएको वा कार्ड विवरण दिनुभएको छ भने पहिल्यै विश्वास गरेको नम्बरबाट तुरुन्तै बैंक वा भुक्तानी सेवा प्रदायकलाई सम्पर्क गर्नुहोस्।",
    limits:"यो जाँचले सामान्य संकेत देखाउँछ। पठाउने व्यक्ति वा लिंकको वास्तविकता प्रमाणित गर्न सक्दैन।",
    guidance:"FTC को फिसिङसम्बन्धी मार्गदर्शन", developer:"डेभलपर परियोजना", workbench:"डेभलपर कार्यक्षेत्र", references:"सन्दर्भ लिंक",
    empty:"पहिले सन्देश वा लिंक राख्नुहोस्।", badLink:"https://example.org जस्तो एउटा पूरा वेबसाइट ठेगाना राख्नुहोस्।",
    stop:"अहिले कुनै कदम नचाल्नुहोस्", verify:"आधिकारिक माध्यमबाट पुष्टि गर्नुहोस्", none:"ठगीका सामान्य संकेत भेटिएनन्",
    stopText:"विश्वासिलो माध्यमबाट अनुरोध पुष्टि नगरेसम्म पैसा र व्यक्तिगत विवरण सुरक्षित राख्नुहोस्।",
    verifyText:"यो सन्देश अप्रत्याशित हो भने आधिकारिक एप, वेबसाइट वा विश्वास गरेको फोन नम्बरबाट पुष्टि गर्नुहोस्।",
    noneText:"अप्रत्याशित सन्देश अझै ठगी हुन सक्छ। पैसा वा व्यक्तिगत विवरण मागिएको छ भने वास्तविक व्यक्तिसँग पुष्टि गर्नुहोस्।",
    hosts:"लिंकमा देखिएको वेबसाइट ठेगाना", secret:"सन्देशले पासवर्ड, कोड, पिन वा भुक्तानी विवरण मागेको देखिन्छ।",
    payment:"सन्देशमा पैसा पठाउन, शुल्क तिर्न वा गिफ्ट कार्ड प्रयोग गर्न भनिएको छ।",
    remote:"सन्देशले अर्को व्यक्तिलाई उपकरणमा पहुँच दिने सफ्टवेयर वा एप फाइल डाउनलोड गर्न भनेको छ।",
    prize:"सन्देशले पुरस्कार, सजिलो कमाइ वा पक्का नाफाको वाचा गर्छ।",
    urgent:"सन्देशले तुरुन्तै केही गर्न दबाब दिन्छ।",
    scheme:"यो ठेगानाले सामान्य वेब लिंकभन्दा फरक ढाँचा प्रयोग गर्छ।",
    userinfo:"लिंकमा @ अघि अर्को पाठ राखिएको छ। माथि देखाइएको ठेगाना लिंकमा लेखिएको गन्तव्य हो।",
    short:"छोटो लिंकले अन्तिम गन्तव्य लुकाउँछ।",
    ip:"लिंकमा वेबसाइटको नामको सट्टा अङ्कको ठेगाना छ।",
    unicode:"वेबसाइटको नाममा अन्तर्राष्ट्रिय अक्षर छन्। आधिकारिक वेबसाइटसँग यसको हिज्जे मिलाउनुहोस्।",
    http:"यो लिंकले सुरक्षित HTTPS जडान प्रयोग गर्दैन।",
    linkFlag:"ठेगाना पाठको रूपमा देखाइएको छ। लिंकले पछि खोल्ने पृष्ठ जाँच गरिएको छैन।",
    messageDemo:"अन्तिम चेतावनी: तपाईंको खाता बन्द हुँदैछ। पुष्टि गर्न तुरुन्तै ओटीपी पठाउनुहोस्। https://account-help.example/verify",
    linkDemo:"https://bank-notice.example@secure-check.example/sign-in",
  },
};
let mode = "message";
let result = null;
const input = $("input");
const developerPath = ["localhost","127.0.0.1"].includes(location.hostname);
if (developerPath) $("professional").href = "/workbench";

function strings() {
  return copy[$("language").value] ?? copy.en;
}

function translate() {
  const labels = strings();
  document.documentElement.lang = $("language").value;
  for (const node of document.querySelectorAll("[data-t]")) node.textContent = labels[node.dataset.t];
  for (const node of document.querySelectorAll("[data-aria]")) node.setAttribute("aria-label", labels[node.dataset.aria]);
  $("language").setAttribute("aria-label", labels.language);
  if (developerPath) $("professional").textContent = labels.workbench;
  $("input-label").textContent = labels[mode === "message" ? "pasteMessage" : "pasteLink"];
  $("check").textContent = labels[mode === "message" ? "check" : "checkLink"];
  input.rows = mode === "message" ? 5 : 2;
  input.setAttribute("inputmode", mode === "message" ? "text" : "url");
  render(false);
}

function render(focus) {
  const labels = strings();
  $("result").hidden = !result || !!result.error;
  $("error").textContent = result?.error ? labels[result.error] : "";
  if ($("result").hidden) return;
  $("result").dataset.level = result.level;
  $("result-title").textContent = labels[result.level];
  $("result-text").textContent = labels[result.level + "Text"];
  $("hosts").textContent = result.hosts.length ? labels.hosts + " — " + result.hosts.join(", ") : "";
  $("flags").replaceChildren(...result.flags.map(flag => {
    const line = document.createElement("li");
    line.textContent = labels[flag === "link" ? "linkFlag" : flag];
    return line;
  }));
  if (focus) $("result-title").focus();
}

function setMode(next) {
  mode = next;
  for (const name of ["message","link"]) $(name).setAttribute("aria-pressed", String(name === mode));
  result = null;
  translate();
  input.focus();
}

function check() {
  result = SafetyChecks.analyze(input.value, mode);
  render(true);
}

$("message").addEventListener("click", () => setMode("message"));
$("link").addEventListener("click", () => setMode("link"));
$("language").addEventListener("change", translate);
$("check").addEventListener("click", check);
$("example").addEventListener("click", () => { input.value = strings()[mode === "message" ? "messageDemo" : "linkDemo"]; check(); });
$("clear").addEventListener("click", () => { input.value = ""; result = null; render(false); input.focus(); });
input.addEventListener("input", () => { result = null; render(false); });
translate();

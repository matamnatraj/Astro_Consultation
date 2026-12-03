import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { secureStorage } from './storage.js';
import { useTheme } from './theme.js';

// App languages shared by both apps. Translations should be reviewed by native speakers before launch.
export const LANGS = [
  { code: 'en', native: 'English', label: 'English', short: 'ENG' },
  { code: 'hi', native: 'हिंदी', label: 'Hindi' },
  { code: 'te', native: 'తెలుగు', label: 'Telugu' },
  { code: 'ta', native: 'தமிழ்', label: 'Tamil' },
  { code: 'kn', native: 'ಕನ್ನಡ', label: 'Kannada' },
  { code: 'mr', native: 'मराठी', label: 'Marathi' },
  { code: 'bn', native: 'বাংলা', label: 'Bengali' },
  { code: 'gu', native: 'ગુજરાતી', label: 'Gujarati' },
];

// Strings used by the shared screens in this package (login, consent, language picker).
const CORE = {
  en: {
    'core.mobile': 'Mobile number', 'core.sendCode': 'Send one-time code', 'core.codeSent': 'Enter the 6-digit code sent by SMS to', 'core.devCode': 'Development mode: code {code} filled in.',
    'core.otp': 'One-time code', 'core.yourName': 'Your name', 'core.verify': 'Verify & continue', 'core.changeNumber': 'Change number', 'core.resend': 'Resend code',
    'core.agree': 'I agree', 'core.beforeContinue': 'Before you continue', 'core.reviewNotices': 'Please review and accept these notices. We record the version and time of your acceptance.',
    'core.accept': 'I have read and accept the', 'core.hideText': 'Hide text', 'core.read': 'Read',
    'lang.choose': 'Choose your app language', 'lang.apply': 'APPLY', 'lang.note': 'Profiles and chats stay in the language they were written in.', 'lang.title': 'App language',
    'call.title': 'Voice call', 'call.ready': 'Ready to call {name}', 'call.calling': 'Calling {name}…', 'call.incoming': '{name} is calling you', 'call.connecting': 'Connecting…',
    'call.connected': 'On call', 'call.ended': 'Call ended', 'call.declined': '{name} declined the call', 'call.failed': 'Call failed', 'call.peerMuted': 'they are muted',
    'call.startFirst': 'The call opens when the session starts.', 'call.accept': 'Accept', 'call.decline': 'Decline', 'call.start': 'Start call', 'call.mute': 'Mute', 'call.unmute': 'Unmute', 'call.hangup': 'Hang up',
    'core.translate': 'Translate messages', 'core.translateOn': 'Translating into your language (AI). The original stays above each translation.',
  },
  hi: {
    "call.title": "वॉइस कॉल",
    "call.ready": "{name} को कॉल करने के लिए तैयार",
    "call.calling": "{name} को कॉल कर रहे हैं…",
    "call.incoming": "{name} आपको कॉल कर रहे हैं",
    "call.connecting": "कनेक्ट हो रहा है…",
    "call.connected": "कॉल पर",
    "call.ended": "कॉल समाप्त",
    "call.declined": "{name} ने कॉल अस्वीकार की",
    "call.failed": "कॉल विफल",
    "call.peerMuted": "वे म्यूट हैं",
    "call.startFirst": "सत्र शुरू होने पर कॉल खुलती है।",
    "call.accept": "स्वीकार करें",
    "call.decline": "अस्वीकार करें",
    "call.start": "कॉल शुरू करें",
    "call.mute": "म्यूट",
    "call.unmute": "अनम्यूट",
    "call.hangup": "कॉल काटें",
    "core.translate": "संदेशों का अनुवाद करें",
    "core.translateOn": "आपकी भाषा में अनुवाद हो रहा है (AI)। मूल संदेश हर अनुवाद के ऊपर रहता है।",
    'core.mobile': 'मोबाइल नंबर', 'core.sendCode': 'वन-टाइम कोड भेजें', 'core.codeSent': 'SMS से भेजा गया 6 अंकों का कोड दर्ज करें:', 'core.devCode': 'डेवलपमेंट मोड: कोड {code} भरा गया।',
    'core.otp': 'वन-टाइम कोड', 'core.yourName': 'आपका नाम', 'core.verify': 'सत्यापित करें और आगे बढ़ें', 'core.changeNumber': 'नंबर बदलें', 'core.resend': 'कोड फिर भेजें',
    'core.agree': 'मैं सहमत हूँ', 'core.beforeContinue': 'आगे बढ़ने से पहले', 'core.reviewNotices': 'कृपया ये सूचनाएँ पढ़ें और स्वीकार करें। हम आपकी स्वीकृति का संस्करण और समय दर्ज करते हैं।',
    'core.accept': 'मैंने पढ़ लिया है और स्वीकार करता/करती हूँ:', 'core.hideText': 'पाठ छिपाएँ', 'core.read': 'पढ़ें',
    'lang.choose': 'अपनी ऐप भाषा चुनें', 'lang.apply': 'लागू करें', 'lang.note': 'प्रोफ़ाइल और चैट उसी भाषा में रहेंगे जिसमें लिखे गए।', 'lang.title': 'ऐप की भाषा',
  },
  te: {
    "call.title": "వాయిస్ కాల్",
    "call.ready": "{name}కి కాల్ చేయడానికి సిద్ధం",
    "call.calling": "{name}కి కాల్ చేస్తోంది…",
    "call.incoming": "{name} మీకు కాల్ చేస్తున్నారు",
    "call.connecting": "కనెక్ట్ అవుతోంది…",
    "call.connected": "కాల్‌లో ఉన్నారు",
    "call.ended": "కాల్ ముగిసింది",
    "call.declined": "{name} కాల్ తిరస్కరించారు",
    "call.failed": "కాల్ విఫలమైంది",
    "call.peerMuted": "వారు మ్యూట్‌లో ఉన్నారు",
    "call.startFirst": "సెషన్ ప్రారంభమైనప్పుడు కాల్ తెరుచుకుంటుంది.",
    "call.accept": "అంగీకరించు",
    "call.decline": "తిరస్కరించు",
    "call.start": "కాల్ ప్రారంభించు",
    "call.mute": "మ్యూట్",
    "call.unmute": "అన్‌మ్యూట్",
    "call.hangup": "కాల్ ముగించు",
    "core.translate": "సందేశాలు అనువదించు",
    "core.translateOn": "మీ భాషలోకి అనువదిస్తోంది (AI). ప్రతి అనువాదం పైన అసలు సందేశం ఉంటుంది.",
    'core.mobile': 'మొబైల్ నంబర్', 'core.sendCode': 'వన్-టైమ్ కోడ్ పంపండి', 'core.codeSent': 'SMS ద్వారా పంపిన 6 అంకెల కోడ్ నమోదు చేయండి:', 'core.devCode': 'డెవలప్‌మెంట్ మోడ్: కోడ్ {code} నింపబడింది.',
    'core.otp': 'వన్-టైమ్ కోడ్', 'core.yourName': 'మీ పేరు', 'core.verify': 'ధృవీకరించి కొనసాగండి', 'core.changeNumber': 'నంబర్ మార్చండి', 'core.resend': 'కోడ్ మళ్లీ పంపండి',
    'core.agree': 'నేను అంగీకరిస్తున్నాను', 'core.beforeContinue': 'కొనసాగే ముందు', 'core.reviewNotices': 'దయచేసి ఈ నోటీసులను చదివి అంగీకరించండి. మీ అంగీకార సంస్కరణ, సమయం నమోదు చేస్తాం.',
    'core.accept': 'నేను చదివి అంగీకరిస్తున్నాను:', 'core.hideText': 'దాచు', 'core.read': 'చదవండి',
    'lang.choose': 'మీ యాప్ భాషను ఎంచుకోండి', 'lang.apply': 'వర్తింపజేయి', 'lang.note': 'ప్రొఫైళ్లు, చాట్‌లు రాసిన భాషలోనే ఉంటాయి.', 'lang.title': 'యాప్ భాష',
  },
  ta: {
    "call.title": "குரல் அழைப்பு",
    "call.ready": "{name}-ஐ அழைக்கத் தயார்",
    "call.calling": "{name}-ஐ அழைக்கிறது…",
    "call.incoming": "{name} உங்களை அழைக்கிறார்",
    "call.connecting": "இணைக்கிறது…",
    "call.connected": "அழைப்பில்",
    "call.ended": "அழைப்பு முடிந்தது",
    "call.declined": "{name} அழைப்பை நிராகரித்தார்",
    "call.failed": "அழைப்பு தோல்வி",
    "call.peerMuted": "அவர் ஒலியடக்கத்தில் உள்ளார்",
    "call.startFirst": "அமர்வு தொடங்கும்போது அழைப்பு திறக்கும்.",
    "call.accept": "ஏற்கவும்",
    "call.decline": "நிராகரி",
    "call.start": "அழைப்பைத் தொடங்கு",
    "call.mute": "ஒலியடக்கு",
    "call.unmute": "ஒலி இயக்கு",
    "call.hangup": "அழைப்பைத் துண்டி",
    "core.translate": "செய்திகளை மொழிபெயர்",
    "core.translateOn": "உங்கள் மொழியில் மொழிபெயர்க்கிறது (AI). ஒவ்வொரு மொழிபெயர்ப்பின் மேலும் மூலச் செய்தி இருக்கும்.",
    'core.mobile': 'மொபைல் எண்', 'core.sendCode': 'ஒருமுறை குறியீடு அனுப்பு', 'core.codeSent': 'SMS மூலம் அனுப்பிய 6 இலக்கக் குறியீட்டை உள்ளிடுக:', 'core.devCode': 'டெவலப்மென்ட் முறை: குறியீடு {code} நிரப்பப்பட்டது.',
    'core.otp': 'ஒருமுறை குறியீடு', 'core.yourName': 'உங்கள் பெயர்', 'core.verify': 'சரிபார்த்துத் தொடர்க', 'core.changeNumber': 'எண்ணை மாற்று', 'core.resend': 'மீண்டும் அனுப்பு',
    'core.agree': 'ஒப்புக்கொள்கிறேன்', 'core.beforeContinue': 'தொடர்வதற்கு முன்', 'core.reviewNotices': 'இந்த அறிவிப்புகளைப் படித்து ஏற்கவும். உங்கள் ஒப்புதலின் பதிப்பு, நேரத்தைப் பதிவு செய்கிறோம்.',
    'core.accept': 'படித்து ஏற்கிறேன்:', 'core.hideText': 'மறை', 'core.read': 'படி',
    'lang.choose': 'உங்கள் செயலி மொழியைத் தேர்வுசெய்க', 'lang.apply': 'பயன்படுத்து', 'lang.note': 'சுயவிவரங்களும் அரட்டைகளும் எழுதிய மொழியிலேயே இருக்கும்.', 'lang.title': 'செயலி மொழி',
  },
  kn: {
    "call.title": "ಧ್ವನಿ ಕರೆ",
    "call.ready": "{name} ಅವರಿಗೆ ಕರೆ ಮಾಡಲು ಸಿದ್ಧ",
    "call.calling": "{name} ಅವರಿಗೆ ಕರೆ ಮಾಡುತ್ತಿದೆ…",
    "call.incoming": "{name} ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತಿದ್ದಾರೆ",
    "call.connecting": "ಸಂಪರ್ಕಿಸುತ್ತಿದೆ…",
    "call.connected": "ಕರೆಯಲ್ಲಿ",
    "call.ended": "ಕರೆ ಮುಗಿದಿದೆ",
    "call.declined": "{name} ಕರೆ ನಿರಾಕರಿಸಿದರು",
    "call.failed": "ಕರೆ ವಿಫಲವಾಗಿದೆ",
    "call.peerMuted": "ಅವರು ಮ್ಯೂಟ್‌ನಲ್ಲಿದ್ದಾರೆ",
    "call.startFirst": "ಸೆಷನ್ ಪ್ರಾರಂಭವಾದಾಗ ಕರೆ ತೆರೆಯುತ್ತದೆ.",
    "call.accept": "ಸ್ವೀಕರಿಸಿ",
    "call.decline": "ನಿರಾಕರಿಸಿ",
    "call.start": "ಕರೆ ಪ್ರಾರಂಭಿಸಿ",
    "call.mute": "ಮ್ಯೂಟ್",
    "call.unmute": "ಅನ್‌ಮ್ಯೂಟ್",
    "call.hangup": "ಕರೆ ಕಡಿತಗೊಳಿಸಿ",
    "core.translate": "ಸಂದೇಶಗಳನ್ನು ಅನುವಾದಿಸಿ",
    "core.translateOn": "ನಿಮ್ಮ ಭಾಷೆಗೆ ಅನುವಾದಿಸುತ್ತಿದೆ (AI). ಪ್ರತಿ ಅನುವಾದದ ಮೇಲೆ ಮೂಲ ಸಂದೇಶ ಇರುತ್ತದೆ.",
    'core.mobile': 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ', 'core.sendCode': 'ಒನ್-ಟೈಮ್ ಕೋಡ್ ಕಳುಹಿಸಿ', 'core.codeSent': 'SMS ಮೂಲಕ ಕಳುಹಿಸಿದ 6 ಅಂಕಿಯ ಕೋಡ್ ನಮೂದಿಸಿ:', 'core.devCode': 'ಡೆವಲಪ್‌ಮೆಂಟ್ ಮೋಡ್: ಕೋಡ್ {code} ತುಂಬಲಾಗಿದೆ.',
    'core.otp': 'ಒನ್-ಟೈಮ್ ಕೋಡ್', 'core.yourName': 'ನಿಮ್ಮ ಹೆಸರು', 'core.verify': 'ಪರಿಶೀಲಿಸಿ ಮುಂದುವರಿಯಿರಿ', 'core.changeNumber': 'ಸಂಖ್ಯೆ ಬದಲಿಸಿ', 'core.resend': 'ಕೋಡ್ ಮತ್ತೆ ಕಳುಹಿಸಿ',
    'core.agree': 'ನಾನು ಒಪ್ಪುತ್ತೇನೆ', 'core.beforeContinue': 'ಮುಂದುವರಿಯುವ ಮೊದಲು', 'core.reviewNotices': 'ದಯವಿಟ್ಟು ಈ ಸೂಚನೆಗಳನ್ನು ಓದಿ ಒಪ್ಪಿಕೊಳ್ಳಿ. ನಿಮ್ಮ ಒಪ್ಪಿಗೆಯ ಆವೃತ್ತಿ ಮತ್ತು ಸಮಯವನ್ನು ದಾಖಲಿಸುತ್ತೇವೆ.',
    'core.accept': 'ನಾನು ಓದಿ ಒಪ್ಪುತ್ತೇನೆ:', 'core.hideText': 'ಮರೆಮಾಡಿ', 'core.read': 'ಓದಿ',
    'lang.choose': 'ನಿಮ್ಮ ಆ್ಯಪ್ ಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ', 'lang.apply': 'ಅನ್ವಯಿಸಿ', 'lang.note': 'ಪ್ರೊಫೈಲ್‌ಗಳು ಮತ್ತು ಚಾಟ್‌ಗಳು ಬರೆದ ಭಾಷೆಯಲ್ಲೇ ಇರುತ್ತವೆ.', 'lang.title': 'ಆ್ಯಪ್ ಭಾಷೆ',
  },
  mr: {
    "call.title": "व्हॉइस कॉल",
    "call.ready": "{name} यांना कॉल करण्यास तयार",
    "call.calling": "{name} यांना कॉल करत आहे…",
    "call.incoming": "{name} तुम्हाला कॉल करत आहेत",
    "call.connecting": "जोडले जात आहे…",
    "call.connected": "कॉलवर",
    "call.ended": "कॉल संपला",
    "call.declined": "{name} यांनी कॉल नाकारला",
    "call.failed": "कॉल अयशस्वी",
    "call.peerMuted": "ते म्यूट आहेत",
    "call.startFirst": "सत्र सुरू झाल्यावर कॉल उघडतो.",
    "call.accept": "स्वीकारा",
    "call.decline": "नाकारा",
    "call.start": "कॉल सुरू करा",
    "call.mute": "म्यूट",
    "call.unmute": "अनम्यूट",
    "call.hangup": "कॉल बंद करा",
    "core.translate": "संदेशांचे भाषांतर करा",
    "core.translateOn": "तुमच्या भाषेत भाषांतर होत आहे (AI). प्रत्येक भाषांतराच्या वर मूळ संदेश राहतो.",
    'core.mobile': 'मोबाइल नंबर', 'core.sendCode': 'वन-टाइम कोड पाठवा', 'core.codeSent': 'SMS ने पाठवलेला 6 अंकी कोड टाका:', 'core.devCode': 'डेव्हलपमेंट मोड: कोड {code} भरला.',
    'core.otp': 'वन-टाइम कोड', 'core.yourName': 'तुमचे नाव', 'core.verify': 'सत्यापित करा आणि पुढे जा', 'core.changeNumber': 'नंबर बदला', 'core.resend': 'कोड पुन्हा पाठवा',
    'core.agree': 'मी सहमत आहे', 'core.beforeContinue': 'पुढे जाण्यापूर्वी', 'core.reviewNotices': 'कृपया या सूचना वाचा आणि स्वीकारा. तुमच्या स्वीकृतीची आवृत्ती आणि वेळ आम्ही नोंदवतो.',
    'core.accept': 'मी वाचले आणि स्वीकारतो/स्वीकारते:', 'core.hideText': 'मजकूर लपवा', 'core.read': 'वाचा',
    'lang.choose': 'तुमची अ‍ॅप भाषा निवडा', 'lang.apply': 'लागू करा', 'lang.note': 'प्रोफाइल आणि चॅट ज्या भाषेत लिहिले त्याच भाषेत राहतील.', 'lang.title': 'अ‍ॅपची भाषा',
  },
  bn: {
    "call.title": "ভয়েস কল",
    "call.ready": "{name}-কে কল করতে প্রস্তুত",
    "call.calling": "{name}-কে কল করা হচ্ছে…",
    "call.incoming": "{name} আপনাকে কল করছেন",
    "call.connecting": "সংযোগ হচ্ছে…",
    "call.connected": "কলে আছেন",
    "call.ended": "কল শেষ",
    "call.declined": "{name} কল প্রত্যাখ্যান করেছেন",
    "call.failed": "কল ব্যর্থ",
    "call.peerMuted": "ওঁরা মিউট আছেন",
    "call.startFirst": "সেশন শুরু হলে কল খুলবে।",
    "call.accept": "গ্রহণ করুন",
    "call.decline": "প্রত্যাখ্যান",
    "call.start": "কল শুরু করুন",
    "call.mute": "মিউট",
    "call.unmute": "আনমিউট",
    "call.hangup": "কল কাটুন",
    "core.translate": "বার্তা অনুবাদ করুন",
    "core.translateOn": "আপনার ভাষায় অনুবাদ হচ্ছে (AI)। প্রতিটি অনুবাদের উপরে মূল বার্তা থাকে।",
    'core.mobile': 'মোবাইল নম্বর', 'core.sendCode': 'ওয়ান-টাইম কোড পাঠান', 'core.codeSent': 'SMS-এ পাঠানো ৬ অঙ্কের কোড লিখুন:', 'core.devCode': 'ডেভেলপমেন্ট মোড: কোড {code} বসানো হয়েছে।',
    'core.otp': 'ওয়ান-টাইম কোড', 'core.yourName': 'আপনার নাম', 'core.verify': 'যাচাই করে এগিয়ে যান', 'core.changeNumber': 'নম্বর বদলান', 'core.resend': 'আবার কোড পাঠান',
    'core.agree': 'আমি সম্মত', 'core.beforeContinue': 'এগোনোর আগে', 'core.reviewNotices': 'অনুগ্রহ করে এই বিজ্ঞপ্তিগুলি পড়ে গ্রহণ করুন। আমরা আপনার সম্মতির সংস্করণ ও সময় নথিভুক্ত করি।',
    'core.accept': 'আমি পড়েছি এবং গ্রহণ করছি:', 'core.hideText': 'লুকান', 'core.read': 'পড়ুন',
    'lang.choose': 'আপনার অ্যাপের ভাষা বেছে নিন', 'lang.apply': 'প্রয়োগ করুন', 'lang.note': 'প্রোফাইল ও চ্যাট যে ভাষায় লেখা, সেই ভাষাতেই থাকবে।', 'lang.title': 'অ্যাপের ভাষা',
  },
  gu: {
    "core.mobile": "મોબાઇલ નંબર",
    "core.sendCode": "વન-ટાઇમ કોડ મોકલો",
    "core.codeSent": "SMS દ્વારા મોકલેલો 6 અંકનો કોડ દાખલ કરો:",
    "core.devCode": "ડેવલપમેન્ટ મોડ: કોડ {code} ભર્યો.",
    "core.otp": "વન-ટાઇમ કોડ",
    "core.yourName": "તમારું નામ",
    "core.verify": "ચકાસો અને આગળ વધો",
    "core.changeNumber": "નંબર બદલો",
    "core.resend": "કોડ ફરી મોકલો",
    "core.agree": "હું સંમત છું",
    "core.beforeContinue": "આગળ વધતા પહેલાં",
    "core.reviewNotices": "કૃપા કરીને આ સૂચનાઓ વાંચીને સ્વીકારો. અમે તમારી સ્વીકૃતિનું સંસ્કરણ અને સમય નોંધીએ છીએ.",
    "core.accept": "મેં વાંચ્યું છે અને સ્વીકારું છું:",
    "core.hideText": "લખાણ છુપાવો",
    "core.read": "વાંચો",
    "lang.choose": "તમારી ઍપ ભાષા પસંદ કરો",
    "lang.apply": "લાગુ કરો",
    "lang.note": "પ્રોફાઇલ અને ચેટ જે ભાષામાં લખાયાં હોય તે જ ભાષામાં રહે છે.",
    "lang.title": "ઍપની ભાષા",
    "call.title": "વૉઇસ કૉલ",
    "call.ready": "{name} ને કૉલ કરવા તૈયાર",
    "call.calling": "{name} ને કૉલ કરી રહ્યા છીએ…",
    "call.incoming": "{name} તમને કૉલ કરી રહ્યા છે",
    "call.connecting": "કનેક્ટ થઈ રહ્યું છે…",
    "call.connected": "કૉલ પર",
    "call.ended": "કૉલ પૂરો થયો",
    "call.declined": "{name} એ કૉલ નકાર્યો",
    "call.failed": "કૉલ નિષ્ફળ",
    "call.peerMuted": "તેઓ મ્યૂટ છે",
    "call.startFirst": "સત્ર શરૂ થાય ત્યારે કૉલ ખુલે છે.",
    "call.accept": "સ્વીકારો",
    "call.decline": "નકારો",
    "call.start": "કૉલ શરૂ કરો",
    "call.mute": "મ્યૂટ",
    "call.unmute": "અનમ્યૂટ",
    "call.hangup": "કૉલ કાપો",
    "core.translate": "સંદેશાઓનો અનુવાદ કરો",
    "core.translateOn": "તમારી ભાષામાં અનુવાદ થઈ રહ્યો છે (AI). દરેક અનુવાદની ઉપર મૂળ સંદેશ રહે છે.",
  },
};

function format(s, vars) {
  if (!vars) return s;
  let out = s;
  for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}
const makeT = (dicts, lang) => (key, vars) => format(dicts[lang]?.[key] ?? dicts.en?.[key] ?? key, vars);
const merge = (extra = {}) => Object.fromEntries(LANGS.map(({ code }) => [code, { ...CORE[code], ...(extra[code] || {}) }]));

const I18nContext = createContext({ lang: 'en', langs: LANGS, t: makeT(merge(), 'en'), setLang: async () => {}, onChange: () => () => {}, hasLocalChoice: async () => false });
export const useI18n = () => useContext(I18nContext);
export const useT = () => useContext(I18nContext).t;

/**
 * Holds the app language. Each app passes its own `dictionaries` ({ en: {...}, hi: {...} }) and a
 * `storageKey`; the strings of this package's shared screens are merged in.
 */
export function I18nProvider({ dictionaries, storageKey, children }) {
  const dicts = useMemo(() => merge(dictionaries), [dictionaries]);
  // Offer only the languages this app has been translated into.
  const langs = useMemo(() => LANGS.filter((l) => l.code === 'en' || dictionaries?.[l.code]), [dictionaries]);
  const [lang, setLangState] = useState('en');
  const [listeners] = useState(() => new Set());
  useEffect(() => { secureStorage.get(storageKey).then((v) => { if (v && langs.some((l) => l.code === v)) setLangState(v); }).catch(() => {}); }, [storageKey, langs]);
  const setLang = useCallback(async (code, { persistRemote = true } = {}) => {
    if (!langs.some((l) => l.code === code)) return;
    setLangState(code);
    await secureStorage.set(storageKey, code).catch(() => {});
    if (persistRemote) listeners.forEach((l) => l(code));
  }, [langs, listeners, storageKey]);
  const value = useMemo(() => ({
    lang,
    langs,
    setLang,
    t: makeT(dicts, lang),
    hasLocalChoice: () => secureStorage.get(storageKey).then(Boolean).catch(() => false),
    onChange: (l) => { listeners.add(l); return () => listeners.delete(l); },
  }), [lang, langs, setLang, dicts, listeners, storageKey]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * Keeps the language in step with the signed-in account: on a device with no saved choice it adopts
 * the account's language (`load` resolves to a code), and every change in the app is sent to `save`.
 */
export function LanguageSync({ load, save }) {
  const { lang, setLang, onChange, hasLocalChoice } = useI18n();
  useEffect(() => {
    let live = true;
    hasLocalChoice().then((local) => {
      if (!local) load().then((code) => { if (live && code && code !== lang) setLang(code, { persistRemote: false }); }).catch(() => {});
    });
    const off = onChange((code) => { save(code).catch(() => {}); });
    return () => { live = false; off(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Bottom sheet with a two-column grid of languages and an APPLY button (default app styling). */
export function LanguagePicker({ visible, onClose }) {
  const c = useTheme();
  const { lang, langs, setLang, t } = useI18n();
  const [pick, setPick] = useState(lang);
  useEffect(() => { if (visible) setPick(lang); }, [visible, lang]);
  const apply = async () => { await setLang(pick); onClose?.(); };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }} onPress={onClose} accessibilityLabel="Close" />
      <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 30, gap: 16 }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: c.border }} />
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, fontSize: 18, fontWeight: '700', color: c.text }}>{t('lang.choose')}</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close language picker"><Text style={{ fontSize: 22, color: c.muted }}>✕</Text></Pressable>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {langs.map((l) => {
            const active = pick === l.code;
            return (
              <Pressable key={l.code} onPress={() => setPick(l.code)} accessibilityRole="radio" accessibilityState={{ checked: active }} accessibilityLabel={l.label}
                style={{ width: '47.5%', borderRadius: 16, paddingVertical: 14, alignItems: 'center', gap: 2, backgroundColor: active ? c.primarySoft : c.bg, borderWidth: 1.5, borderColor: active ? c.primary : c.border }}>
                {active ? <Text style={{ position: 'absolute', top: 6, right: 10, color: c.primary, fontWeight: '700' }}>✓</Text> : null}
                <Text style={{ fontSize: 20, fontWeight: '700', color: active ? c.primary : c.text }}>{l.short || l.native}</Text>
                <Text style={{ fontSize: 13, color: c.muted }}>{l.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={{ fontSize: 12, color: c.muted }}>{t('lang.note')}</Text>
        <Pressable onPress={apply} accessibilityRole="button" accessibilityLabel={t('lang.apply')} style={({ pressed }) => ({ backgroundColor: c.primary, borderRadius: 12, paddingVertical: 15, alignItems: 'center', opacity: pressed ? 0.85 : 1 })}>
          <Text style={{ color: c.onPrimary, fontWeight: '700', fontSize: 16 }}>{t('lang.apply')}</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/** Compact button showing the current language code; opens the picker. */
export function LanguageButton({ style }) {
  const c = useTheme();
  const { lang } = useI18n();
  const [open, setOpen] = useState(false);
  const cur = LANGS.find((l) => l.code === lang);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`App language: ${cur?.label}`} hitSlop={8}
        style={[{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 16, borderWidth: 1, borderColor: c.border, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: c.surface }, style]}>
        <Text style={{ fontSize: 14, color: c.primary }}>文A</Text>
        <Text style={{ fontSize: 12, fontWeight: '700', color: c.text }}>{lang.toUpperCase()}</Text>
      </Pressable>
      <LanguagePicker visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

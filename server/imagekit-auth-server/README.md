# Viora — ImageKit Authentication Endpoint

خادم مصادقة رسمي لـ ImageKit خاص برفع صور غلاف الغرف في تطبيق Viora.
هذا الخادم هو المكان **الوحيد** الذي يحمل `IMAGEKIT_PRIVATE_KEY` — لا يصل
أبدًا إلى تطبيق Flutter، تمامًا بنفس الفلسفة المستخدمة مسبقًا في المشروع
لخادم توكن Agora (`TokenService.tokenServerBaseUrl`).

## التدفق

1. تطبيق Flutter (`ImageKitService`) يرسل طلب `GET /imagekit-auth` مع
   ترويسة `Authorization: Bearer <Firebase ID Token>`.
2. الخادم يتحقق من صحة التوكن عبر `firebase-admin`.
3. عند النجاح، يُعيد الخادم `{ token, expire, signature }` مُولَّدة عبر
   SDK ImageKit الرسمي (`imagekit.getAuthenticationParameters()`).
4. تطبيق Flutter يستخدم هذه القيم + الـ Public Key لرفع الصورة مباشرة
   إلى `https://upload.imagekit.io/api/v1/files/upload`.

## التشغيل محليًا

```bash
cd server/imagekit-auth-server
cp .env.example .env   # ثم املأ القيم الحقيقية
npm install
npm start
```

## النشر (مثال: Render، بنفس أسلوب خادم Agora الحالي)

1. أنشئ خدمة Node جديدة على Render (أو أي مزود مشابه) تُشير إلى مجلد
   `server/imagekit-auth-server`.
2. Build command: `npm install` — Start command: `npm start`.
3. أضف متغيرات البيئة التالية من إعدادات الخدمة (Environment):
   - `IMAGEKIT_PUBLIC_KEY`
   - `IMAGEKIT_PRIVATE_KEY`
   - `IMAGEKIT_URL_ENDPOINT`
   - `FIREBASE_SERVICE_ACCOUNT` (محتوى JSON كامل كسطر واحد)
   - `ALLOWED_ORIGINS` (اختياري)
4. بعد النشر، انسخ رابط الخدمة (مثال:
   `https://viora-imagekit-auth.onrender.com`) وضعه في:
   `lib/services/imagekit_service.dart` → `authEndpointUrl` (أضف
   `/imagekit-auth` في نهاية الرابط).

## ملاحظات أمان

- لا يوجد أي مسار في هذا الخادم يُعيد `IMAGEKIT_PRIVATE_KEY` نفسه —
  فقط بيانات موقّعة صالحة لمدة محدودة (`expire`).
- كل طلب يتطلب Firebase ID Token صالحًا (المستخدمون غير المسجّلين
  لا يحصلون على أي توقيع).
- يوجد Rate Limiting بسيط لكل مستخدم (20 طلب/دقيقة) للحماية من إساءة
  الاستخدام.
- `helmet` مفعّل لإضافة ترويسات HTTP أمان قياسية.

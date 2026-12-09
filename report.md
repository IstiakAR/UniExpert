# UniExpert ওয়েবসাইট: পূর্ণাঙ্গ কাজের রিপোর্ট

## ১. রিপোর্টের সারাংশ

UniExpert হলো ঢাকা বিশ্ববিদ্যালয়কে কেন্দ্র করে তৈরি একটি ক্যাম্পাস নেটওয়ার্ক। এর উদ্দেশ্য হলো শিক্ষার্থী, শিক্ষক, অ্যালামনাই ও মেন্টরদের মধ্যে যোগাযোগ, পোস্ট, প্রশ্নোত্তর, গ্রুপ এবং মেন্টরশিপের সুযোগ দেওয়া। সাইটে সদস্যদের জন্য মূল অ্যাপ এবং প্রশাসকদের জন্য পৃথক অ্যাডমিন কনসোল রয়েছে।

প্রকল্পটি তিনটি প্রধান স্তরে কাজ করে:

1. **ফ্রন্টএন্ড:** React দিয়ে তৈরি সদস্যদের ওয়েব অ্যাপ এবং আলাদা admin console।
2. **ব্যাকএন্ড:** Node.js ও Express API—লগইন, অনুমতি যাচাই, ফিচারের নিয়ম এবং ডেটা আদান-প্রদান পরিচালনা করে।
3. **ডেটাবেস:** PostgreSQL—ব্যবহারকারী, পোস্ট, সেশন, গ্রুপ, OTP, নোটিফিকেশন ও অন্যান্য রেকর্ড সংরক্ষণ করে।

প্রধান ফ্রন্টএন্ড প্রবেশপথ [src/App.jsx](src/App.jsx), সদস্যদের API ক্লায়েন্ট [src/lib/api.js](src/lib/api.js), সার্ভার রুট [server/app.js](server/app.js), আর ডেটাবেস স্কিমা ও পরিবর্তনের ইতিহাস [server/migrations/](server/migrations/) ফোল্ডারে আছে।

## ২. সিস্টেমের গঠন

```text
ব্যবহারকারীর ব্রাউজার
       │
       ├── সদস্যদের React/Vite অ্যাপ :5173
       │       └── /api এবং /uploads → Express API :4000
       │
       └── Admin console :5174 (ডেভেলপমেন্টে আলাদা Vite সার্ভার)
                       └── /admin/api → Express API :4000
                                       │
                                       └── PostgreSQL :5432
```

### কোন অংশ কী করে

- **React/Vite সদস্য অ্যাপ:** লগইন, ড্যাশবোর্ড, ফিড, প্রোফাইল ও অন্যান্য ইন্টারফেস দেখায়।
- **Vite proxy:** ব্রাউজারের `/api` অনুরোধগুলো API সার্ভারে পাঠায়। তাই API বন্ধ থাকলে Vite সাধারণত `502 Bad Gateway` দেখায়।
- **Express API:** অনুরোধের ইনপুট যাচাই, সেশন/ভূমিকা/মালিকানা যাচাই, ব্যবসায়িক নিয়ম প্রয়োগ এবং PostgreSQL-এ query চালায়।
- **PostgreSQL:** ব্যবহারকারীর তথ্য এবং অ্যাপের স্থায়ী ডেটা রাখে। সার্ভার চালুর সময় migration প্রয়োগ করে স্কিমাকে আপডেট রাখে।
- **Admin console:** সদস্যদের অ্যাপ থেকে আলাদা static HTML/CSS/JavaScript অ্যাপ। এর login session ও API পথও আলাদা।

প্রধান সার্ভার এন্ট্রি [server/index.js](server/index.js); ডেভেলপমেন্টে API, সদস্য অ্যাপ ও admin console একসাথে চালানোর স্ক্রিপ্ট [server/dev.mjs](server/dev.mjs)।

## ৩. ব্যবহারকারী সাইটে ঢুকলে কী ঘটে

1. React অ্যাপ চালু হয়ে `/api/auth/me` অনুরোধ করে আগের লগইন সেশন আছে কি না পরীক্ষা করে।
2. সঠিক session cookie থাকলে API সংশ্লিষ্ট ব্যবহারকারীকে খুঁজে ড্যাশবোর্ডের জন্য প্রোফাইল ফেরত দেয়।
3. ব্যবহারকারী লগইন না করে থাকলে লগইন/নিবন্ধন পেজ দেখানো হয়।
4. লগইন বা নিবন্ধন সফল হলে API session cookie দেয়। পরবর্তী API অনুরোধে ব্রাউজার cookie পাঠায়।
5. logout করলে API ডেটাবেসে থাকা session মুছে cookie পরিষ্কার করে।

এই প্রবাহের ফ্রন্টএন্ড অংশ [src/App.jsx](src/App.jsx)-এ, আর API request wrapper [src/lib/api.js](src/lib/api.js)-এ আছে। লগইন না করা অবস্থায় `/api/auth/me` থেকে `401` পাওয়া স্বাভাবিক—এটি নিজে থেকে সার্ভার-সংযোগের সমস্যা নয়।

## ৪. নিবন্ধন, লগইন ও পরিচয় যাচাই

### ইমেইল ও পাসওয়ার্ড দিয়ে নিবন্ধন

নিবন্ধন ফর্মে নাম, ইমেইল, পাসওয়ার্ড, ভূমিকা এবং প্রাসঙ্গিক একাডেমিক তথ্য নেওয়া হয়। নিবন্ধনের আগে ইমেইলে ৬ সংখ্যার OTP পাঠানো এবং সেটি যাচাই করা হয়।

- OTP ডেটাবেসে hash আকারে রাখা হয়; সরাসরি কোড হিসেবে নয়।
- কোডের মেয়াদ ১০ মিনিট।
- পুনরায় কোড পাঠানোর আগে ৬০ সেকেন্ড অপেক্ষা করতে হয়।
- ভুল কোড দেওয়ার চেষ্টার সর্বোচ্চ সীমা আছে।
- `nodemailer` দিয়ে SMTP ব্যবহার করে ইমেইল পাঠানো হয়। SMTP কনফিগার না থাকলে ডেভেলপমেন্টে OTP console-এ দেখানোর fallback আছে।

নিবন্ধন ও OTP-সংক্রান্ত UI [src/pages/LoginPage.jsx](src/pages/LoginPage.jsx), API [server/otp.js](server/otp.js) এবং [server/app.js](server/app.js)-এ রয়েছে। সার্ভার নাম, ইমেইল, পাসওয়ার্ড, role, বিভাগ ও session-এর মতো ইনপুটও যাচাই করে।

### লগইন ও পাসওয়ার্ড রিসেট

- পাসওয়ার্ড সার্ভারে hash করে সংরক্ষণ করা হয়।
- লগইনের পর session database-এ রাখা হয় এবং session cookie ব্রাউজারে পাঠানো হয়।
- “Remember me” দিয়ে cookie ব্রাউজার বন্ধ হওয়ার পরও থাকবে কি না নিয়ন্ত্রণ করা যায়।
- পাসওয়ার্ড ভুলে গেলে OTP দিয়ে যাচাই করে নতুন পাসওয়ার্ড সেট করা যায়।
- পাসওয়ার্ড রিসেটের সময় পুরোনো session বাতিল করা হয়।

### ভূমিকা

সদস্য অ্যাপে student, faculty, alumni ও mentor/expert ধরনের ব্যবহার আছে। সাধারণ সদস্য নিজের প্রোফাইল থেকে role change request পাঠাতে পারেন; প্রশাসক প্রমাণপত্র দেখে আবেদন অনুমোদন বা প্রত্যাখ্যান করতে পারেন। Admin account দিয়ে সদস্যদের login page-এ লগইন করা যায় না।

### Google sign-in

Google sign-in প্রকৃত OAuth/OIDC flow ব্যবহার করে—শুধু UI-তে বোতাম দেখানো নয়। এটি চালু করতে Google OAuth client ID, secret এবং মিল থাকা redirect URI কনফিগার করা লাগে। কনফিগারেশন না থাকলে Google sign-in অনুপলব্ধ থাকে। বিদ্যমান password account-কে Google account-এর সঙ্গে স্বয়ংক্রিয়ভাবে জোড়া হয় না; সদস্যকে আগে password দিয়ে ঢুকে তারপর profile থেকে link করতে হয়। OAuth বাস্তবায়ন [server/google-oauth.js](server/google-oauth.js) ও [server/app.js](server/app.js)-এ ব্যবহৃত।

## ৫. সদস্য ড্যাশবোর্ডের ফিচার

ড্যাশবোর্ডের view ও ব্যবহারকারীর কাজ [src/pages/DashboardPage.jsx](src/pages/DashboardPage.jsx)-এ সমন্বিত। নেভিগেশন ও category তথ্য [src/components/dashboard/shared.js](src/components/dashboard/shared.js)-এ রাখা।

### হোম ফিড ও পোস্ট

- সদস্যরা ক্যাম্পাসের পোস্ট দেখতে পারেন।
- নিজের পোস্ট তৈরি, সম্পাদনা ও মুছে ফেলা যায়।
- পোস্টে লাইক, মন্তব্য, শেয়ার ও bookmark করা যায়।
- পোস্টে media সংযুক্তির সমর্থন আছে।
- category, tag ও search দিয়ে কনটেন্ট খোঁজা যায়।
- অনুপযুক্ত পোস্ট moderator-দের কাছে রিপোর্ট করা যায়।

পোস্ট, মন্তব্য, reaction ও media-এর ডেটা PostgreSQL-এ থাকে। পোস্ট ও মন্তব্যের API [server/app.js](server/app.js)-এ।

### ট্যাগ ও বিষয়ভিত্তিক অনুসরণ

সাইটে Academics, Career, Higher Studies, Skills & Projects, Community এবং Campus Life-এর মতো domain/tag ব্যবস্থা রয়েছে। সদস্যরা tag দিয়ে পোস্ট ব্রাউজ করতে এবং tag follow করতে পারেন। সংশ্লিষ্ট API [server/tags.js](server/tags.js)-এ।

### গ্রুপ

গ্রুপ তৈরি, সদস্য খোঁজা, আমন্ত্রণ পাঠানো, আমন্ত্রণ গ্রহণ বা প্রত্যাখ্যান করা, গ্রুপের সদস্য পরিচালনা এবং গ্রুপ পোস্ট করার ফিচার রয়েছে। গ্রুপের সদস্যপদ ও অনুমতি সার্ভারে যাচাই হয়। গ্রুপ route-গুলো [server/groups/routes.js](server/groups/routes.js)-এ, আর group post route [server/groups/posts.js](server/groups/posts.js)-এ।

### মেন্টরশিপ

সদস্যরা mentor/expert খুঁজে mentorship request পাঠাতে পারেন। Mentor incoming request গ্রহণ বা প্রত্যাখ্যান করতে পারেন। যাচাইকৃত Faculty ও Alumni-রা Edit profile থেকে mentor হিসেবে যোগ দিতে বা ছেড়ে যেতে পারেন; যোগ দেওয়ার সময় উপলভ্য দিন ও start/end time picker দিয়ে সময়সীমা নির্বাচন করতে হয়। যোগ দিলে সময়সূচি People profile এবং mentorship directory-তে দেখা যায়। Mentor card-এ নামের নিচে role ও department এবং আলাদাভাবে বর্তমান পদ/কর্মস্থল ও কয়েকটি দক্ষতা দেখা যায়; একই সার্চ দিয়ে পদ, দক্ষতা, নাম, বিভাগ ও বিশ্ববিদ্যালয়ের ভিত্তিতে mentor খোঁজা যায়। কার্ডের View profile অপশনে একই Mentorship page-এর মধ্যে profile dialog খোলে, যেখানে profile details ও posts দেখা যায়; verified expert profile-ও অন্তর্ভুক্ত। এই ফিচার `/api/experts`, `/api/requests` ও profile API-এর মাধ্যমে চলে; ফ্রন্টএন্ড অংশ [src/components/dashboard/MentorshipView.jsx](src/components/dashboard/MentorshipView.jsx)-এ।

### Help / প্রশ্নোত্তর

সদস্যরা কোনো বিষয়ে প্রশ্ন করতে, উত্তর দিতে, প্রশ্ন skip করতে এবং উপযুক্ত উত্তর গ্রহণ করতে পারেন। কিছু প্রশ্নের সঙ্গে mentorship offer যুক্ত করা যায়। API [server/help.js](server/help.js), UI [src/components/dashboard/HelpView.jsx](src/components/dashboard/HelpView.jsx)-এ।

### প্রোফাইল, নোটিফিকেশন ও রিপোর্ট

- নিজের profile তথ্য সম্পাদনা এবং profile link share করা যায়।
- যাচাইকৃত Faculty ও Alumni profile edit থেকে mentor availability যোগ/পরিবর্তন বা mentorship directory থেকে opt out করতে পারেন।
- role পরিবর্তনের আবেদন ও তার অবস্থা দেখা যায়।
- group invite ও অন্যান্য activity notification হিসেবে পাওয়া যায়।
- পোস্ট বা কনটেন্ট রিপোর্ট করা যায়।
- **People directory:** Header-এর একই search ব্যবহার করে Student, Faculty, Alumni ট্যাবে মানুষ খোঁজা যায়—নাম, department, university, current workplace ও পূর্বের কাজের তথ্য দিয়ে। যাচাইকৃত ব্যক্তির profile, campus post এবং public contact তথ্য দেখা এবং Message action ব্যবহার করা যায়।

প্রোফাইল ও role-change API [server/app.js](server/app.js)-এ এবং notification/report API [server/notifications.js](server/notifications.js)-এ।

### বুকমার্ক ও মেসেজ

- **বুকমার্ক:** এই মুহূর্তে ব্রাউজারের `localStorage`-এ থাকে; সার্ভার-সিঙ্কড নয়।
- **মেসেজ:** PostgreSQL-এ direct conversation ও message সংরক্ষিত হয়; inbox-এ unread count এবং read cursor থাকে। শুধু যাচাইকৃত Student, Faculty ও Alumni-দের মধ্যে message পাঠানো যায় এবং প্রতি message সর্বোচ্চ ২,০০০ অক্ষর। API [server/messaging.js](server/messaging.js), UI [src/components/dashboard/MessengerView.jsx](src/components/dashboard/MessengerView.jsx)-এ।

## ৬. Admin console

Admin interface [admin/](admin/) ফোল্ডারে থাকা framework-free HTML/CSS/JavaScript অ্যাপ। এর কাজের মধ্যে রয়েছে:

- admin-only login এবং session পরিচালনা
- overview: ব্যবহারকারী, পোস্ট, ভূমিকা ও activity-এর সারসংক্ষেপ
- ব্যবহারকারী খোঁজা; role বা status পরিবর্তন
- role-change আবেদন ও evidence পর্যালোচনা
- audit log দেখা
- অনুমোদিত database table browse করা
- সীমাবদ্ধ read-only `SELECT`/`WITH` query চালানো

Admin session সদস্যদের session থেকে আলাদা। Mutating admin request-এ CSRF header যাচাই হয়; sensitive database column console-এ দেখানো হয় না। Admin route বাস্তবায়ন [server/admin-routes.js](server/admin-routes.js), আর UI-এর JavaScript [admin/app.js](admin/app.js)-এ।

## ৭. ডেটাবেস ও স্থায়ী তথ্য

PostgreSQL migration-গুলো [server/migrations/](server/migrations/) ফোল্ডারে ক্রমানুসারে রাখা হয়। সার্ভার চালুর সময় migration প্রযোজ্য হলে সেটি চালায় এবং কোন migration প্রয়োগ হয়েছে তা `schema_migrations`-এ রাখে।

মূল ডেটার ধরন:

- `users`, `sessions` ও Google OAuth account
- `posts`, `post_comments`, `post_reactions` এবং media সম্পর্ক
- tags, domains ও tag follow
- groups ও group membership/invites
- OTP code, password reset এবং notification
- help questions/answers, mentorship requests, role-change request
- admin sessions ও audit logs

Foreign key, unique constraint, check constraint, index, transaction—এসব ডেটার সামঞ্জস্য রক্ষায় ব্যবহৃত হয়। Multi-step কাজ যেমন account তৈরি ও session তৈরি একসাথে transaction-এ করা হয়। প্রধান প্রাথমিক টেবিলের উদাহরণ [server/migrations/001_init.sql](server/migrations/001_init.sql)-এ।

## ৮. নিরাপত্তা ও অনুমতি

- সুরক্ষিত API route-এ server-side authentication এবং role/ownership যাচাই হয়; শুধু UI লুকিয়ে রাখা নিরাপত্তার বিকল্প নয়।
- session cookie `HttpOnly`; logout করলে session record বাতিল হয়।
- Password hash করা হয়; OTP-ও database-এ hash আকারে রাখা হয়।
- login, registration এবং write operation-এ rate limiting রয়েছে।
- production-এ শক্তিশালী `SESSION_SECRET` প্রয়োজন; production cookie-তে secure flag ব্যবহার হয়।
- Google OAuth flow-তে state/nonce ও PKCE যাচাইয়ের ব্যবস্থা আছে।
- Admin-এর পৃথক cookie, CSRF check, audit trail ও সীমাবদ্ধ read-only database query রয়েছে।
- API JSON body-এর আকার সীমিত করে এবং ইনপুট যাচাই করে।

কিছু সীমাবদ্ধতা: rate limiter in-memory, তাই একাধিক API instance-এর মধ্যে ভাগ হয় না; search-এর কিছু অংশ সহজ string matching ব্যবহার করে।

## ৯. স্থানীয়ভাবে চালানো ও build

প্রয়োজনীয় runtime: Node.js 24+ এবং PostgreSQL 14+।

```bash
npm install
npm run db:setup
npm run dev:all
```

সাধারণত `dev:all` চালালে API `4000`, সদস্য অ্যাপ `5173`, এবং admin console `5174` পোর্টে ওঠে। আলাদা টার্মিনালে চালাতে:

```bash
npm run server
npm run dev
npm run dev:admin
```

Production build ও preview:

```bash
npm run build
npm run preview
```

`.env`-এ database, session, SMTP বা OAuth সংক্রান্ত secret রাখা যেতে পারে; প্রকৃত secret কোনো রিপোর্ট, chat, source file বা version control-এ প্রকাশ/commit করা উচিত নয়। কনফিগারেশনের বিবরণ [server/config.js](server/config.js)-এ।

## ১০. আগের 502 সমস্যার কারণ ও যাচাই

আগের browser log-এ `/api/auth/me`, `/api/auth/google/config` এবং `/api/auth/otp/send`-এ `502` দেখা গিয়েছিল। অনুসন্ধানে দেখা যায়, `nodemailer` `package.json` ও lockfile-এ dependency হিসেবে ছিল, কিন্তু স্থানীয় `node_modules`-এ অনুপস্থিত ছিল। ফলে API-এর auth/OTP module import ব্যর্থ হয়ে সার্ভার শুরু হচ্ছিল না; Vite-এর proxy তখন `502` দিচ্ছিল।

Missing dependency পুনরুদ্ধারের পর API চালু করে Vite proxy দিয়ে পরীক্ষা করা হয়েছিল:

- Google config request: `200`
- `/api/auth/me`: `401` যখন browser-এ লগইন session নেই—প্রত্যাশিত
- OTP endpoint-এ email-ছাড়া test body: `400` validation response—অর্থাৎ request API-তে পৌঁছেছে; কোনো বাস্তব OTP ইমেইল পাঠানো হয়নি

এই dependency restore-এ tracked source file পরিবর্তন করা হয়নি। পুরো test suite বা production deployment এই যাচাইয়ের অংশ ছিল না।

## ১১. বাস্তবায়ন-অবস্থা ও নথি সংক্রান্ত সতর্কতা

- **বাস্তব backend আছে:** authentication, OTP/password reset, posts, tags, group operations, mentorship, help, notifications ও admin console।
- **সীমিত ফিচার:** bookmark browser-local। Messaging direct conversations-এর জন্য persistent API ব্যবহার করে, তবে group messaging বা real-time push নয়; inbox প্রায় ১০ সেকেন্ড অন্তর refresh হয়।
- **ডেটাবেসে table থাকা মানেই সম্পূর্ণ ফিচার নয়:** events, jobs বা lost-and-found-এর মতো কিছু ধারণার schema থাকলেও সবগুলোর ব্যবহারযোগ্য UI/API আছে—এমন ধরে নেওয়া যাবে না।
- **README-তে কিছু পুরোনো বক্তব্য আছে:** সেখানে group API নেই এবং email delivery/password reset নেই—এমন পুরোনো limitation লেখা আছে; বর্তমান source-এ group routes এবং OTP/password-reset code পাওয়া যায়। ফিচারের বর্তমান অবস্থা বোঝার ক্ষেত্রে code-কে অগ্রাধিকার দেওয়া হয়েছে।

## ১২. প্রধান কোড-পথের তালিকা

| অংশ | ফাইল/ফোল্ডার |
|---|---|
| React app entry ও session restore | [src/App.jsx](src/App.jsx) |
| Login/register/OTP UI | [src/pages/LoginPage.jsx](src/pages/LoginPage.jsx) |
| Dashboard ও feature routing | [src/pages/DashboardPage.jsx](src/pages/DashboardPage.jsx) |
| Frontend API client | [src/lib/api.js](src/lib/api.js) |
| Express routes ও middleware | [server/app.js](server/app.js) |
| Server boot, migration ও seed | [server/index.js](server/index.js) |
| App config | [server/config.js](server/config.js) |
| OTP ও password reset | [server/otp.js](server/otp.js) |
| Groups | [server/groups/](server/groups/) |
| Admin API/UI | [server/admin-routes.js](server/admin-routes.js), [admin/](admin/) |
| PostgreSQL migrations | [server/migrations/](server/migrations/) |
| Setup ও usage notes | [README.md](README.md) |

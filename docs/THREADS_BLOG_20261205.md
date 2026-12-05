# Threads personal blog — owner decision 5 December 2026

Old queue publication and automatic refill are paused. Do not add queued posts or resume the old product quotas. The refill task 6aeae6bb41f88191a8be3c21a037acc6 was explicitly paused. Keep existing history, images, GIF support, OAuth and reply handling. No new repository, Worker, token, paid service or scheduler is needed.

Production source is feature/threads-auto-replies (PR135), not main. Source 18f1cf51b8d6b030ca952eae5a4934afc8788965 includes stock through19December; main's26November queue is stale. PR146 based on main was closed without merging. Never deploy main's older Worker over this implementation.

POST_QUEUE_PAUSED=true stops the scheduled post path after scheduling the independent comment scan. The existing quarter-hour cron remains solely to preserve09:00/15:00/21:00 Bangkok comment checks. /media-status reports queuePaused=true and no active upcoming posts. No stored post or receipt is deleted; no historical resend.

Editorial direction: personal observations, strong/sometimes dark humor, self-irony, topical satire, relevant GIFs, real photos and short clips. Verify news before topical jokes; do not invent owner experiences or call generated pictures documentary. Gradually integrate products/books only when relevant. No fixed increased cadence has been approved. Reuse the reviewed methods from coreyhaines31/marketingskills and the own-performance feedback idea of krumjahn/threads-growth-skill; no package installation, cookie export or unverified algorithm multipliers.

Draft tone examples (not queued or published):
- ИИ обещали забрать мою работу. Пока забрали деньги за подписки.
- Взрослая жизнь — это когда «есть планы на вечер?» звучит как угроза.
- Моё финансовое планирование: сначала смотрю на море. Потом на баланс. Потом снова на море.
- Пассивный доход пока ведёт себя как родственник: на словах поможет, но трубку не берёт.
- Бессмертие звучит заманчиво, пока не представишь вечную двухфакторную авторизацию.
- Уведомление «мы обновили условия» — современная версия «нам надо поговорить».

Validation:24/24 Worker tests passed locally, including a due-post simulation proving zero queue access and exactly three comment scans over96 quarter-hour ticks. Syntax checks pass. Isolated deployment and live queuePaused verification pending; do not claim production stopped until observed.

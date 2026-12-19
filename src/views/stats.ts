import { db } from '../db'
import { computeStats } from '../stats'
import { app, plural, tabBar } from '../ui'

const DAY_LABELS = ['D', 'L', 'M', 'M', 'J', 'V', 'S']

export async function renderStats() {
  const [logs, cards] = await Promise.all([db.reviewLogs.toArray(), db.cards.toArray()])
  const s = computeStats(logs, cards)
  const max = Math.max(1, ...s.last7.map((d) => d.count))

  app().innerHTML = `
    <main class="screen">
      <h1>Stats</h1>
      <div class="tiles">
        <div class="tile streak-tile"><span>Série</span><strong>🔥 ${s.streak} j</strong></div>
        <div class="tile"><span>Réussite (30 j)</span><strong>${s.successRate === null ? '–' : `${Math.round(s.successRate * 100)} %`}</strong></div>
      </div>
      <section class="panel chart-panel">
        <p class="small-text muted">Révisions, 7 derniers jours</p>
        <div class="chart" role="img" aria-label="${s.last7.map((d) => `${new Date(d.day).toLocaleDateString('fr-FR', { weekday: 'long' })} : ${d.count}`).join(', ')}">
          ${s.last7
            .map(
              (d, i) => `<div class="bar-col">
                <span class="bar-value">${d.count || ''}</span>
                <div class="bar ${i === 6 ? 'today' : ''}" style="height:${Math.round((d.count / max) * 100)}%"></div>
                <span class="bar-label">${DAY_LABELS[new Date(d.day).getDay()]}</span>
              </div>`,
            )
            .join('')}
        </div>
      </section>
      <section class="panel">
        <div class="kv"><span>Cartes maîtrisées</span><strong>${s.mastered}</strong></div>
        <div class="kv"><span>À revoir demain</span><strong>${s.dueTomorrow}</strong></div>
        <div class="kv"><span>Révisions au total</span><strong>${s.totalReviews}</strong></div>
      </section>
      <p class="muted small-text">Une carte est « maîtrisée » quand FSRS estime que tu t'en souviendras encore dans 3 semaines (stabilité ≥ 21 jours). La réussite est la part des réponses autres qu'« Encore ». ${plural(cards.length, 'carte', 'cartes')} au total.</p>
    </main>
    ${tabBar('stats')}
  `
}

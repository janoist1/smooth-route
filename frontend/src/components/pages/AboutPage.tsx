import { Link } from 'react-router-dom'
import { RQI_LEVELS } from 'modules/ui'
import { ROUTES } from '../../routes'
import MainLayout from '../MainLayout'
import './AboutPage.css'

const levelLabels = RQI_LEVELS.map(level => level.label_hu).join(', ')

export default function AboutPage() {
  return (
    <MainLayout publicSurface>
      <main className="sr-page">
        <article className="about-page__content">
          <section aria-labelledby="about-intro">
            <h1 className="sr-title" id="about-intro">Rólunk</h1>
            <p>
              A Simaút független, ingyenes térkép a magyar utak becsült burkolatállapotáról.
              Segít összevetni az útvonalakat, és kényelmesebb, simább lehetőséget választani indulás előtt.
            </p>
            <Link className="about-page__map-link sr-btn sr-btn--primary" to={ROUTES.HOME.path}>Vissza a térképhez</Link>
          </section>

          <section aria-labelledby="about-method">
            <h2 className="sr-title" id="about-method">Hogyan működik?</h2>
            <p>
              Utcaképfelvételek alapján mesterséges intelligencia becsüli meg az útburkolat látható
              állapotát. A térkép színei ezt a becslést mutatják egy ötfokú skálán. A skála {RQI_LEVELS.length} fokozata sorrendben {levelLabels}.
            </p>
            <ul className="about-page__legend" aria-label="Útminőségi szintek">
              {RQI_LEVELS.map(level => (
                <li className="sr-chip" key={level.value}>
                  <span className="about-page__swatch" style={{ backgroundColor: level.color }} />
                  {level.label_hu}
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="about-goal">
            <h2 className="sr-title" id="about-goal">Célunk</h2>
            <p>
              Szeretnénk, hogy indulás előtt könnyebb legyen kényelmes, járműkímélő útvonalat választani.
              A térkép kiegészítő tájékoztatás: a hivatalos útállapot-információt és a közútkezelők
              munkáját nem helyettesíti.
            </p>
          </section>

          <section aria-labelledby="about-faq">
            <h2 className="sr-title" id="about-faq">GYIK</h2>
            <h3>Hivatalos adat ez?</h3>
            <p>
              Nem. Az értékelések mesterséges intelligenciával készült, tájékoztató jellegű becslések.
              Hivatalos útállapot-információért az illetékes közútkezelő a mérvadó.
            </p>
            <h3>Mennyire pontos az értékelés?</h3>
            <p>A becslés tévedhet, ezért kezeld fenntartással. Budapesten egyelőre bizonytalanabb.</p>
            <h3>Mennyire friss az adat?</h3>
            <p>
              Az értékelés a felvétel idején látható állapotot mutatja. A részletkártyán megnézheted
              a felvétel dátumát vagy időszakát. Azóta változhatott a burkolat.
            </p>
            <h3>Miért nincs adat az utcámról?</h3>
            <p>A térkép a már elemzett utakat mutatja. A lefedettség egyelőre részleges.</p>
          </section>
        </article>
      </main>
    </MainLayout>
  )
}

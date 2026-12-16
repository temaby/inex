import { useEffect, useState } from "react";
import { ArrowRight, Globe2, Target, UsersRound, WalletCards } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Num, SegmentedControl } from "../components/primitives";
import "./Landing.css";

// Illustrative monthly totals, independent of signed-in data and exchange rates.
const samples = {
  personal: { income: 2400, housing: 800, groceries: 380, travel: 240, other: 180 },
  family: { income: 4200, housing: 1300, groceries: 850, travel: 450, other: 400 },
};

const categories = [
  { key: "housing", color: "var(--income-500)" },
  { key: "groceries", color: "#ed9474" },
  { key: "travel", color: "var(--transfer-500)" },
  { key: "other", color: "#eac064" },
] as const;

const MonthlyExample = () => {
  const { t, i18n } = useTranslation();
  const [family, setFamily] = useState(false);
  const sample = family ? samples.family : samples.personal;
  const expenses = categories.reduce((sum, { key }) => sum + sample[key], 0);
  const money = { currency: "€", fractionDigits: 0, locale: i18n.language } as const;

  return (
    <section className="landing-demo" aria-label={t("landing.example")}>
      <div className="landing-demo__header">
        <h2>{t("landing.example")}</h2>
        <SegmentedControl
          ariaLabel={t("landing.view")}
          value={family ? "family" : "personal"}
          options={[
            { key: "personal", label: t("landing.personal") },
            { key: "family", label: t("landing.family") },
          ]}
          onChange={key => setFamily(key === "family")}
        />
      </div>
      <div aria-live="polite" aria-atomic="true">
        <dl className="landing-demo__flows">
          <div>
            <dt>{t("landing.income")}</dt>
            <dd><Num {...money} value={sample.income} signage="signed" /></dd>
          </div>
          <div>
            <dt>{t("landing.spent")}</dt>
            <dd><Num {...money} value={-expenses} signage="signed" /></dd>
          </div>
          <div>
            <dt>{t("landing.net")}</dt>
            <dd><Num {...money} value={sample.income - expenses} kind="neutral" signage="signed" /></dd>
          </div>
        </dl>
        <h3>{t("landing.byCategory")}</h3>
        <div className="landing-demo__distribution">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            {categories.map(({ key, color }, index) => {
              const offset = categories.slice(0, index).reduce((sum, item) => sum + sample[item.key], 0);
              return (
                <circle key={key} cx="60" cy="60" r="50" fill="none" stroke={color}
                  strokeWidth="17" pathLength="100" transform="rotate(-90 60 60)"
                  strokeDasharray={`${sample[key] * 100 / expenses - 0.8} 100`}
                  strokeDashoffset={-offset * 100 / expenses} />
              );
            })}
          </svg>
          <dl>
            {categories.map(({ key, color }) => (
              <div key={key}>
                <dt><span style={{ backgroundColor: color }} />{t(`landing.${key}`)}</dt>
                <dd><Num {...money} value={sample[key]} kind="neutral" signage="color-only" /></dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
};

const features = [
  { key: "accounts", Icon: WalletCards },
  { key: "budgets", Icon: Target },
  { key: "household", Icon: UsersRound },
];

const Landing = () => {
  const { t, i18n } = useTranslation();
  const otherLanguage = i18n.language === "ru" ? "en" : "ru";

  useEffect(() => {
    const originalTitle = document.title;
    document.title = t("landing.title");
    return () => { document.title = originalTitle; };
  }, [t]);

  const switchLanguage = () => {
    void i18n.changeLanguage(otherLanguage);
    localStorage.setItem("i18n_lang", otherLanguage);
  };

  return (
    <div className="landing" lang={i18n.language}>
      <header className="landing-wrap landing-header">
        <img src="/assets/logo-horizontal.svg" alt="InEx" width="132" height="48" />
        <nav aria-label={t("nav.mainNav")}>
          <a href="#features">{t("landing.features")}</a>
          <button type="button" onClick={switchLanguage} aria-label={t("landing.switchLanguage")}>
            <Globe2 aria-hidden="true" size={17} />{otherLanguage.toUpperCase()}
          </button>
          <Link to="/login">{t("auth.signIn")}</Link>
        </nav>
      </header>
      <main>
        <div className="landing-wrap landing-hero">
          <section className="landing-copy">
            <h1>{t("landing.headline")} <span>{t("landing.accent")}</span></h1>
            <p>{t("landing.lead")}</p>
            <div className="landing-actions">
              <Link to="/login">{t("landing.open")} <ArrowRight aria-hidden="true" size={19} /></Link>
              <Link to="/register">{t("landing.invite")}</Link>
            </div>
          </section>
          <MonthlyExample />
        </div>
        <section id="features" className="landing-features" aria-label={t("landing.features")}>
          <div className="landing-wrap">
            {features.map(({ key, Icon }) => (
              <div key={key}>
                <Icon size={28} aria-hidden="true" />
                <h2>{t(`landing.${key}Title`)}</h2>
                <p>{t(`landing.${key}Body`)}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
};

export default Landing;

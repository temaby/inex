import { configureStore } from "@reduxjs/toolkit";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import en from "../public/locales/en/translation.json";
import ru from "../public/locales/ru/translation.json";
import auth, { clearAuth, setCredentials } from "./store/auth/auth-slice";
import linkedAccount from "./store/linkedAccount/linked-account-slice";
import App from "./App";

vi.mock("./store/auth/auth-actions", () => ({ restoreSession: () => ({ type: "test/restore" }) }));
vi.mock("./store/rates/rates-action", () => ({ fetchRatesForDate: () => ({ type: "test/rates" }) }));
vi.mock("./store/linkedAccount/linked-account-actions", () => ({ fetchLinkedAccountContext: vi.fn() }));
vi.mock("./pages/Dashboard", () => ({ default: () => <div>Private dashboard</div> }));
vi.mock("./pages/Login", () => ({ default: () => <div>Login form</div> }));

const renderApp = async (path = "/") => {
  const store = configureStore({ reducer: { auth: auth.reducer, linkedAccount: linkedAccount.reducer } });
  const translations = createInstance();
  await translations.init({
    lng: "en",
    resources: { en: { translation: en }, ru: { translation: ru } },
  });
  render(
    <I18nextProvider i18n={translations}>
      <Provider store={store}>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </Provider>
    </I18nextProvider>,
  );
  return store;
};

describe("InEx entry routes", () => {
  afterEach(() => localStorage.removeItem("i18n_lang"));

  it("waits for session restoration, then sends a returning user to the dashboard", async () => {
    const store = await renderApp();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.queryByText("Private dashboard")).not.toBeInTheDocument();
    act(() => { store.dispatch(setCredentials({ accessToken: "fixture", expiresIn: 600 })); });
    expect(await screen.findByText("Private dashboard")).toBeVisible();
    expect(screen.queryByText(en.landing.accent)).not.toBeInTheDocument();
  });

  it("offers login and invitation registration, with a localized interactive example for guests", async () => {
    const user = userEvent.setup();
    const store = await renderApp();
    act(() => { store.dispatch(clearAuth()); });
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(en.landing.accent);
    expect(screen.getByRole("link", { name: en.landing.open })).toHaveAttribute("href", "/login");
    expect(screen.getByRole("link", { name: en.landing.invite })).toHaveAttribute("href", "/register");
    expect(screen.getByText("380 €")).toBeVisible();
    await user.click(screen.getByRole("button", { name: en.landing.family }));
    expect(screen.getByText("850 €")).toBeVisible();
    expect(screen.queryByText("380 €")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: en.landing.switchLanguage }));
    expect(await screen.findByText(ru.landing.accent)).toBeVisible();
    expect(screen.getByRole("button", { name: ru.landing.family, pressed: true })).toBeVisible();
    expect(localStorage.getItem("i18n_lang")).toBe("ru");
  });

  it("still redirects a signed-out dashboard deep link to login, not the landing page", async () => {
    const store = await renderApp("/dashboard");
    act(() => { store.dispatch(clearAuth()); });
    expect(await screen.findByText("Login form")).toBeVisible();
    expect(screen.queryByText(en.landing.accent)).not.toBeInTheDocument();
  });
});

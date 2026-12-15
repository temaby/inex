import * as React from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { Alert, Dropdown, Select } from "antd";
import type { MenuProps } from "antd";
import {
    ArrowLeftRight,
    BarChart3,
    ChevronDown,
    LayoutDashboard,
    LogOut,
    Target,
    Tag,
    UserRound,
    Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import { logoutUser } from "../store/auth/auth-actions";
import { linkedAccountActions } from "../store/linkedAccount/linked-account-slice";
import "./AppShell.css";

interface AppShellProps {
    frame: PageFrame;
    title: string;
    subtitle?: string;
    headerClassName?: string;
    extra?: React.ReactNode;
    controls?: React.ReactNode;
    children: React.ReactNode;
}

type PageFrame = "management" | "analytics" | "analytics-wide" | "settings" | "reading";

type NavKey = "dashboard" | "transactions" | "accounts" | "categories" | "budgets" | "reports";

interface NavItem {
    key: NavKey;
    labelKey: string;
    path: `/${NavKey}`;
    icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
    { key: "dashboard", labelKey: "nav.dashboard", path: "/dashboard", icon: LayoutDashboard },
    { key: "transactions", labelKey: "nav.transactions", path: "/transactions", icon: ArrowLeftRight },
    { key: "accounts", labelKey: "nav.accounts", path: "/accounts", icon: Wallet },
    { key: "categories", labelKey: "nav.categories", path: "/categories", icon: Tag },
    { key: "budgets", labelKey: "nav.budgets", path: "/budgets", icon: Target },
    { key: "reports", labelKey: "nav.reports", path: "/reports", icon: BarChart3 },
] as const;

const getInitials = (username?: string) => {
    const normalized = username?.trim();

    if (!normalized) {
        return "IN";
    }

    return normalized.slice(0, 2).toUpperCase();
};

const AppShell = ({ frame, title, subtitle, headerClassName, extra, controls, children }: AppShellProps) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const dispatch = useAppDispatch();
    const location = useLocation();
    const username = useAppSelector((s) => s.auth.user?.username);
    const linkedAccount = useAppSelector((s) => s.linkedAccount);
    const selectedLinkedAccount = linkedAccount.linkState?.linkedAccounts.find(
        (account) => account.id === linkedAccount.selectedLinkedUserId,
    );
    const currentPage = location.pathname.slice(1).split("/", 1)[0];
    const supportsLinkedContext = currentPage === "transactions"
        || location.pathname.replace(/\/+$/, "") === "/dashboard"
        || currentPage === "accounts"
        || currentPage === "categories"
        || currentPage === "budgets"
        || currentPage === "reports";
    const initials = getInitials(username);

    React.useEffect(() => {
        if (currentPage !== "dashboard" && linkedAccount.dashboardFamilySelected) {
            dispatch(linkedAccountActions.selectLinkedUser(null));
        }
    }, [currentPage, dispatch, linkedAccount.dashboardFamilySelected]);

    const handleNavigate = (path: string) => {
        navigate(path);
    };

    const handleLogout = async () => {
        await dispatch(logoutUser());
    };

    const linkedAccountOptions = [
        { label: t("linkedAccount.myData"), value: "self" },
        ...(currentPage === "dashboard" && linkedAccount.linkState?.linkedAccounts.length
            ? [{ label: t("dashboard.family.option"), value: "family" }] : []),
        ...(linkedAccount.linkState?.linkedAccounts.map((account) => ({
            label: t("linkedAccount.linkedOption", {
                username: account.username,
                currency: account.baseCurrency,
            }),
            value: String(account.id),
        })) ?? []),
    ];

    const profileMenuItems: MenuProps["items"] = [
        {
            key: "profile",
            icon: <UserRound size={15} aria-hidden="true" />,
            label: t("nav.profile"),
        },
        {
            key: "logout",
            icon: <LogOut size={15} aria-hidden="true" />,
            label: t("nav.signOut"),
        },
    ];

    const handleProfileMenuClick: MenuProps["onClick"] = async ({ key }) => {
        if (key === "profile") {
            handleNavigate("/profile");
            return;
        }

        if (key === "logout") {
            await handleLogout();
        }
    };

    return (
        <div className="inex-shell">
            <header className="inex-topnav r-topnav">
                <div className="inex-topnav__brand r-topnav-brand">
                    <picture className="inex-logo">
                        <source media="(max-width: 380px)" srcSet="/favicon.svg" />
                        <img src="/assets/logo-horizontal.svg" alt="InEx" width="352" height="128" />
                    </picture>
                </div>

                <nav className="inex-topnav__items r-topnav-items" aria-label={t("nav.mainNav")}>
                    {NAV_ITEMS.map((item) => {
                        const Icon = item.icon;
                        const active = currentPage === item.key;

                        return (
                            <button
                                key={item.key}
                                type="button"
                                className={`inex-nav-tab${active ? " is-active" : ""}`}
                                aria-current={active ? "page" : undefined}
                                onClick={() => handleNavigate(item.path)}
                            >
                                <Icon size={15} strokeWidth={1.9} aria-hidden="true" />
                                <span>{t(item.labelKey)}</span>
                            </button>
                        );
                    })}
                </nav>

                <div className="inex-topnav__actions r-topnav-actions">
                    {supportsLinkedContext
                    && linkedAccount.linkState?.state === "master"
                    && linkedAccountOptions.length > 1 ? (
                        <Select
                            aria-label={t("linkedAccount.selectorLabel")}
                            className="inex-linked-account-select"
                            loading={linkedAccount.loading}
                            onChange={(value) => dispatch(value === "family"
                                ? linkedAccountActions.selectFamily()
                                : linkedAccountActions.selectLinkedUser(value === "self" ? null : Number(value)))}
                            options={linkedAccountOptions}
                            popupMatchSelectWidth={false}
                            value={currentPage === "dashboard" && linkedAccount.dashboardFamilySelected ? "family"
                                : selectedLinkedAccount ? String(selectedLinkedAccount.id) : "self"}
                        />
                    ) : null}
                    <Dropdown
                        menu={{ items: profileMenuItems, onClick: handleProfileMenuClick }}
                        placement="bottomRight"
                        trigger={["click"]}
                    >
                        <button
                            type="button"
                            className="inex-user-pill r-user-pill"
                            aria-label={t("nav.profile")}
                        >
                            <span className="inex-user-pill__avatar" aria-hidden="true">{initials}</span>
                            {username && <span className="inex-user-pill__name r-user-pill-name">{username}</span>}
                            <ChevronDown className="inex-user-pill__chevron" size={14} strokeWidth={1.9} aria-hidden="true" />
                        </button>
                    </Dropdown>
                </div>
            </header>

            {linkedAccount.unavailable ? (
                <Alert
                    banner
                    closable
                    className="inex-linked-account-alert"
                    message={t("linkedAccount.unavailable")}
                    onClose={() => dispatch(linkedAccountActions.dismissUnavailable())}
                    showIcon
                    type="warning"
                />
            ) : null}

            <div className={`inex-page-head r-page-head${headerClassName ? ` ${headerClassName}` : ""}`}>
                <div className={`inex-page-frame inex-page-frame--${frame} inex-page-head__frame${controls ? " inex-page-head__frame--with-controls" : ""}`}>
                    <div className="inex-page-head__main">
                        {subtitle && <div className="inex-page-head__subtitle" data-qa="page-eyebrow">{subtitle}</div>}
                        <h1 className="inex-page-head__title r-page-head-title" data-qa="page-title">{title}</h1>
                    </div>
                    {extra && <div className="inex-page-head__right r-page-head-right" data-qa="page-primary-action">{extra}</div>}
                    {controls && <div className="inex-page-head__controls">{controls}</div>}
                </div>
            </div>

            <main className="inex-page-body r-page-body">
                <div className={`inex-page-frame inex-page-frame--${frame}`}>{children}</div>
            </main>

            <nav className="r-bottom-nav" aria-label={t("nav.mainNav")}>
                {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = currentPage === item.key;

                    return (
                        <button
                            key={item.key}
                            type="button"
                            className={`r-bottom-nav__item${active ? " is-active" : ""}`}
                            aria-current={active ? "page" : undefined}
                            onClick={() => handleNavigate(item.path)}
                        >
                            <span className="r-bottom-nav__icon-wrap">
                                <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
                            </span>
                            <span>{t(item.labelKey)}</span>
                        </button>
                    );
                })}
            </nav>
        </div>
    );
};

export { AppShell };
export type { AppShellProps, PageFrame };
export default AppShell;

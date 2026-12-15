import { useEffect, useState } from "react";
import { Alert, Spin } from "antd";
import { ArrowLeft, Plus } from "lucide-react";
import { Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { InExButton } from "../components/primitives";
import BasicPage from "../layouts/BasicPage";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import { linkedAccountActions } from "../store/linkedAccount/linked-account-slice";
import { FamilyReportCategoryDrawer } from "./FamilyReportCategories/FamilyReportCategoryDrawer";
import {
    getFamilyReportConfiguration, reportCategoryTypeKey, reportCategoryTypes,
    type FamilyReportCategory, type FamilyReportConfiguration,
} from "./FamilyReportCategories/family-report-category-api";
import "./FamilyReportCategories/family-report-categories.css";

const FamilyReportCategoriesPage = () => {
    const { t } = useTranslation();
    const dispatch = useAppDispatch();
    const navigate = useNavigate();
    const [configuration, setConfiguration] = useState<FamilyReportConfiguration | null>(null);
    const [loadingError, setLoadingError] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [loadVersion, setLoadVersion] = useState(0);
    const [editor, setEditor] = useState<{ category?: FamilyReportCategory; open: boolean } | null>(null);

    useEffect(() => {
        const controller = new AbortController();
        getFamilyReportConfiguration(controller.signal).then((response) => {
            if (!controller.signal.aborted) setConfiguration(response);
        }).catch(() => {
            if (!controller.signal.aborted) setLoadingError(true);
        });
        return () => controller.abort();
    }, [loadVersion]);

    const close = () => setEditor((current) => current && { ...current, open: false });
    const reload = () => {
        setEditor(null);
        setConfiguration(null);
        setLoadingError(false);
        setLoadVersion((version) => version + 1);
    };

    const returnToFamily = () => {
        dispatch(linkedAccountActions.selectFamily());
        navigate("/dashboard");
    };

    const unmapped = configuration?.participants.map((participant) => ({
        ...participant,
        categories: participant.categories.filter((source) => source.effectiveFamilyCategoryId === null),
    })).filter((participant) => participant.categories.length > 0) ?? [];

    return (
        <BasicPage title={t("familyReportCategories.title")} frame="management" extra={(
            <div className="family-category-header-actions">
                <InExButton icon={<ArrowLeft size={16} aria-hidden="true" />} onClick={returnToFamily}>
                    {t("dashboard.family.option")}
                </InExButton>
                <InExButton kind="primary" icon={<Plus size={16} aria-hidden="true" />}
                    disabled={configuration === null} onClick={() => setEditor({ open: true })}>
                    {t("familyReportCategories.add")}
                </InExButton>
            </div>
        )}>
            <div className="family-category-workspace">
                {notice && <Alert type="warning" showIcon closable onClose={() => setNotice(null)} message={notice} />}
                {loadingError && <Alert type="error" showIcon message={t("familyReportCategories.loadError")}
                    action={<InExButton size="sm" onClick={reload}>{t("dashboard.family.refresh")}</InExButton>} />}
                {!configuration && !loadingError && (
                    <div className="family-category-loading" role="status"><Spin />{t("familyReportCategories.loading")}</div>
                )}
                {configuration && (
                    <>
                        <section className="family-category-panel" aria-label={t("familyReportCategories.title")}>
                            {configuration.categories.length === 0 && <p>{t("familyReportCategories.empty")}</p>}
                            {[reportCategoryTypes.expense, reportCategoryTypes.income].map((type) => {
                                const categories = configuration.categories.filter((category) => category.type === type);
                                if (categories.length === 0) return null;
                                return (
                                    <table key={type}>
                                        <caption>{t(reportCategoryTypeKey(type))}</caption>
                                        <thead>
                                            <tr>
                                                <th scope="col">{t("categories.name")}</th>
                                                <th scope="col">{t("familyReportCategories.status")}</th>
                                                <th scope="col">{t("familyReportCategories.mappings")}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {categories.map((category) => (
                                                <tr key={category.id} onClick={() => setEditor({ category, open: true })}>
                                                    <th scope="row">
                                                        <button type="button" className="family-category-row-button"
                                                            onClick={(event) => {
                                                                event.stopPropagation();
                                                                setEditor({ category, open: true });
                                                            }}>
                                                            {category.name}
                                                        </button>
                                                    </th>
                                                    <td>{t(category.isActive ? "familyReportCategories.active" : "familyReportCategories.inactive")}</td>
                                                    <td>{category.mappings.length}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                );
                            })}
                        </section>
                        <section className="family-category-panel family-category-coverage" aria-labelledby="family-category-coverage">
                            <h2 id="family-category-coverage">{t("familyReportCategories.unmapped")}</h2>
                            <p>{t("familyReportCategories.coverage", {
                                mapped: configuration.coverage.mappedCount, total: configuration.coverage.totalCount,
                            })}</p>
                            {unmapped.length === 0 && <p>{t("familyReportCategories.noUnmapped")}</p>}
                            {unmapped.map((participant) => (
                                <details key={participant.userId}>
                                    <summary>{participant.username} ({participant.categories.length})</summary>
                                    <ul>
                                        {participant.categories.map((source) => (
                                            <li key={source.id}>{source.path}{!source.isActive &&
                                                <> · {t("familyReportCategories.inactive")}</>}</li>
                                        ))}
                                    </ul>
                                </details>
                            ))}
                        </section>
                    </>
                )}
                {configuration && editor && <FamilyReportCategoryDrawer
                    key={editor.category?.id ?? "create"}
                    category={editor.category}
                    open={editor.open}
                    configuration={configuration}
                    onClose={close}
                    afterOpenChange={(open) => { if (!open) setEditor(null); }}
                    onSaved={() => { setNotice(null); reload(); }}
                    onStale={(message) => { setNotice(message); reload(); }}
                />}
            </div>
        </BasicPage>
    );
};

const FamilyReportCategories = () => {
    const userId = useAppSelector((state) => state.auth.user?.id);
    const { linkState, loading, sessionUserId } = useAppSelector((state) => state.linkedAccount);
    if (loading || sessionUserId !== userId) return null;
    if (linkState?.state !== "master") return <Navigate to="/dashboard" replace />;
    return <FamilyReportCategoriesPage key={userId} />;
};

export default FamilyReportCategories;

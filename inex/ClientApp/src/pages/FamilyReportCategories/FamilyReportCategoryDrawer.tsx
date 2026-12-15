import { useRef, useState } from "react";
import { Button, Checkbox, Form, Input, InputNumber, Modal, Select, Switch } from "antd";
import axios from "axios";
import { useTranslation } from "react-i18next";

import { InExButton } from "../../components/primitives";
import { FormDrawer } from "../../components/primitives/FormDrawer";
import { parseAxiosError } from "../../utils/parseAxiosError";
import { FamilyReportMappingPicker } from "./FamilyReportMappingPicker";
import {
    deleteFamilyReportCategory, reportCategoryTypeKey, reportCategoryTypes, saveFamilyReportCategory, supportsReportType,
    type FamilyReportCategory, type FamilyReportCategoryFields, type FamilyReportConfiguration, type FamilyReportMapping,
} from "./family-report-category-api";

interface DrawerProps {
    category?: FamilyReportCategory;
    configuration: FamilyReportConfiguration;
    open: boolean;
    onClose: () => void;
    afterOpenChange: (open: boolean) => void;
    onSaved: () => void;
    onStale: (message: string) => void;
}

const formId = "family-report-category-editor";

export function FamilyReportCategoryDrawer({
    category, configuration, open, onClose, afterOpenChange, onSaved, onStale,
}: DrawerProps) {
    const { t } = useTranslation();
    const [form] = Form.useForm<FamilyReportCategoryFields>();
    const [mappings, setMappings] = useState<FamilyReportMapping[]>(category?.mappings ?? []);
    const [showPicker, setShowPicker] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [confirmation, setConfirmation] = useState<"delete" | "discard" | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const inFlight = useRef(false);
    const initialValues: FamilyReportCategoryFields = category ?? {
        name: "",
        type: reportCategoryTypes.expense,
        isActive: true,
        sortOrder: 0,
    };
    const type = Form.useWatch("type", form) ?? initialValues.type;
    const mappingGroups = configuration.participants.map((participant) => ({
        participant,
        entries: mappings.filter((mapping) => mapping.sourceUserId === participant.userId).flatMap((mapping) => {
            const source = participant.categories.find((entry) => entry.id === mapping.sourceCategoryId);
            return source ? [{ mapping, source }] : [];
        }),
    })).filter(({ entries }) => entries.length > 0);
    const incompatible = mappingGroups.some(({ entries }) => entries.some(({ source }) => !supportsReportType(source, type)));

    const changeMappings = (next: FamilyReportMapping[]) => {
        setMappings(next);
        setDirty(true);
    };

    const mutate = async (operation: () => Promise<unknown>) => {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setError(null);
        try {
            await operation();
            onSaved();
        } catch (failure) {
            const status = axios.isAxiosError(failure) ? failure.response?.status : undefined;
            if (status === 404 || status === 409) {
                onStale(t(status === 409 ? "errors.family-category-conflict" : "familyReportCategories.scopeChanged"));
            } else {
                setError(status === 422
                    ? parseAxiosError(failure, t("familyReportCategories.saveError"), t)
                    : t("familyReportCategories.saveError"));
            }
        } finally {
            inFlight.current = false;
            setBusy(false);
        }
    };

    return (
        <>
            <FormDrawer
                title={t(category ? "familyReportCategories.edit" : "familyReportCategories.create")}
                subtitle={category?.name}
                open={open}
                afterOpenChange={afterOpenChange}
                busy={busy}
                error={error}
                onClose={() => {
                    if (inFlight.current) return;
                    if (dirty) setConfirmation("discard");
                    else onClose();
                }}
                deleteAction={category && (
                    <Button danger type="text" aria-haspopup="dialog" disabled={busy} onClick={() => setConfirmation("delete")}>
                        {t("common.delete")}
                    </Button>
                )}
                submitAction={(
                    <InExButton kind="primary" type="submit" form={formId} aria-busy={busy}
                        disabled={busy || incompatible || Boolean(category && !dirty)}>
                        {t(category ? "common.save" : "common.create")}
                    </InExButton>
                )}
            >
                <Form<FamilyReportCategoryFields>
                    id={formId}
                    form={form}
                    layout="vertical"
                    disabled={busy}
                    initialValues={initialValues}
                    onValuesChange={() => setDirty(true)}
                    onFinish={(fields) => { if (!incompatible) void mutate(() => saveFamilyReportCategory(fields, mappings, category)); }}
                    scrollToFirstError={{ focus: true }}
                >
                    <section className="form-drawer-section" aria-labelledby={`${formId}-details`}>
                        <h2 id={`${formId}-details`}>{t("categories.drawer.basicInformation")}</h2>
                        <Form.Item name="name" label={t("categories.name")} rules={[
                            { required: true, whitespace: true, message: t("errors.name.required") },
                            { max: 255, message: t("errors.name.max_length") },
                        ]}>
                            <Input maxLength={255} />
                        </Form.Item>
                        <Form.Item name="type" label={t("familyReportCategories.type")}>
                            <Select options={Object.values(reportCategoryTypes).map((value) => ({
                                value, label: t(reportCategoryTypeKey(value)),
                            }))} />
                        </Form.Item>
                        <Form.Item name="sortOrder" className="family-category-order" label={t("familyReportCategories.sortOrder")} rules={[
                            { required: true, type: "integer", min: 0, max: 2147483647, message: t("errors.family-category-sort-order") },
                        ]}>
                            <InputNumber min={0} max={2147483647} precision={0} />
                        </Form.Item>
                        <div className="form-drawer-setting">
                            <label htmlFor={`${formId}-active`}>{t("categories.drawer.activeSetting")}</label>
                            <Form.Item name="isActive" valuePropName="checked" noStyle>
                                <Switch id={`${formId}-active`} />
                            </Form.Item>
                        </div>
                    </section>
                    <section className="form-drawer-section" aria-labelledby={`${formId}-mappings`}>
                        <h2 id={`${formId}-mappings`}>{t("familyReportCategories.mappings")}</h2>
                        {mappingGroups.map(({ participant, entries }) => (
                            <div key={participant.userId} className="family-category-mapping-group">
                                <h3>{participant.username}</h3>
                                <ul>
                                    {entries.map(({ source, mapping }) => (
                                        <li key={source.id} className="family-category-mapping">
                                            <div>
                                                <span>{source.path}</span>
                                                {!supportsReportType(source, type) && (
                                                    <small className="family-category-incompatible">{t("familyReportCategories.incompatible")}</small>
                                                )}
                                                {!source.isActive && <small>{t("familyReportCategories.inactive")}</small>}
                                            </div>
                                            <Button type="link" danger htmlType="button" className="family-category-remove"
                                                aria-label={t("familyReportCategories.removePath", { path: source.path })}
                                                onClick={() => changeMappings(mappings.filter((entry) => entry !== mapping))}>
                                                {t("familyReportCategories.remove")}
                                            </Button>
                                            <Checkbox checked={mapping.includeDescendants}
                                                aria-label={t("familyReportCategories.includeDescendantsFor", { path: source.path })}
                                                onChange={(event) => changeMappings(mappings.map((entry) => entry === mapping
                                                    ? { ...entry, includeDescendants: event.target.checked } : entry))}>
                                                {t("familyReportCategories.includeDescendants")}
                                            </Checkbox>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        ))}
                        {showPicker ? (
                            <FamilyReportMappingPicker
                                key={type}
                                configuration={configuration}
                                mappings={mappings}
                                type={type}
                                targetId={category?.id}
                                onAdd={(added) => changeMappings([...mappings, ...added])}
                            />
                        ) : (
                            <InExButton size="sm" disabled={busy} onClick={() => setShowPicker(true)}>
                                {t("familyReportCategories.addMappings")}
                            </InExButton>
                        )}
                    </section>
                </Form>
            </FormDrawer>
            <Modal
                open={confirmation !== null}
                title={t(confirmation === "delete" ? "familyReportCategories.deleteConfirm" : "categories.discardConfirm")}
                cancelText={t(confirmation === "delete" ? "common.cancel" : "categories.keepEditing")}
                okText={t(confirmation === "delete" ? "common.delete" : "categories.discardChanges")}
                okButtonProps={{ danger: true }}
                onCancel={() => setConfirmation(null)}
                onOk={() => {
                    if (confirmation === "delete" && category) void mutate(() => deleteFamilyReportCategory(category.id));
                    if (confirmation === "discard") onClose();
                    setConfirmation(null);
                }}
            />
        </>
    );
}

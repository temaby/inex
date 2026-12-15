import { useMemo, useState } from "react";
import { Checkbox, Form, Select, TreeSelect } from "antd";
import type { TreeSelectProps } from "antd";
import { useTranslation } from "react-i18next";

import { InExButton } from "../../components/primitives";
import {
    supportsReportType,
    type FamilyReportConfiguration, type FamilyReportMapping, type ReportCategoryType,
} from "./family-report-category-api";

type Selection = { value: number };

interface PickerProps {
    configuration: FamilyReportConfiguration;
    mappings: FamilyReportMapping[];
    type: ReportCategoryType;
    targetId?: number;
    onAdd: (mappings: FamilyReportMapping[]) => void;
}

export function FamilyReportMappingPicker({ configuration, mappings, type, targetId, onAdd }: PickerProps) {
    const { t } = useTranslation();
    const [userId, setUserId] = useState(configuration.participants[0]?.userId);
    const [selected, setSelected] = useState<Selection[]>([]);
    const [includeDescendants, setIncludeDescendants] = useState(false);
    const { participants, categories } = configuration;
    const participant = participants.find((candidate) => candidate.userId === userId);

    const treeData = useMemo<TreeSelectProps["treeData"]>(() => {
        const familyNames = new Map(categories.map((category) => [category.id, category.name]));
        const selectedIds = new Set(mappings.map((mapping) => mapping.sourceCategoryId));
        const sources = participant?.categories ?? [];
        const byId = new Map(sources.map((source) => [source.id, source]));
        return sources.map((source) => {
            const ancestry = new Set([source.id]);
            let parentId = source.parentId;
            while (parentId !== null && byId.has(parentId) && !ancestry.has(parentId)) {
                ancestry.add(parentId);
                parentId = byId.get(parentId)?.parentId ?? null;
            }
            const explicitId = source.explicitFamilyCategoryId;
            const mappedElsewhere = explicitId !== null && explicitId !== targetId;
            const added = selectedIds.has(source.id);
            const compatible = supportsReportType(source, type);
            const direction = source.hasIncome && source.hasExpense ? "mixedDirection"
                : source.hasIncome ? "income" : source.hasExpense ? "expense" : null;
            const details = [
                direction ? t(`familyReportCategories.${direction}`) : null,
                added ? t("familyReportCategories.selectedMapping") : null,
                mappedElsewhere ? t("familyReportCategories.explicitMapping", { name: familyNames.get(explicitId) }) : null,
                source.inheritedFromCategoryId !== null
                    ? t("familyReportCategories.inheritedMapping", { name: familyNames.get(source.effectiveFamilyCategoryId ?? 0) })
                    : null,
                !compatible ? t("familyReportCategories.incompatible") : null,
                !source.isActive ? t("familyReportCategories.inactive") : null,
            ].filter(Boolean);
            const unavailable = mappedElsewhere || added || !compatible;
            return {
                id: source.id,
                pId: (parentId === null ? source.parentId : null) ?? 0,
                value: source.id,
                title: <span className="family-category-tree-label">{source.name}
                    {details.length > 0 && <small>{details.join(" · ")}</small>}
                </span>,
                path: source.path,
                disableCheckbox: unavailable,
                selectable: !unavailable,
            };
        });
    }, [categories, mappings, participant, t, targetId, type]);

    const add = () => {
        if (!participant) return;
        const available = new Set(treeData?.filter((node) => !node.disableCheckbox).map((node) => node.value));
        onAdd(selected.filter(({ value }) => available.has(value)).map(({ value }) => ({
            sourceUserId: participant.userId,
            sourceCategoryId: value,
            includeDescendants,
        })));
        setSelected([]);
    };

    return (
        <div className="family-category-picker">
            <Form.Item label={t("familyReportCategories.participant")} htmlFor="family-mapping-participant">
                <Select
                    id="family-mapping-participant"
                    options={participants.map((user) => ({ value: user.userId, label: user.username }))}
                    value={userId}
                    onChange={(value) => { setUserId(value); setSelected([]); }}
                />
            </Form.Item>
            <Form.Item label={t("familyReportCategories.sourceCategories")} htmlFor="family-mapping-source">
                <TreeSelect<Selection[]>
                    id="family-mapping-source"
                    allowClear
                    showSearch
                    maxTagCount="responsive"
                    treeCheckable
                    treeCheckStrictly
                    treeDataSimpleMode={{ rootPId: 0 }}
                    treeData={treeData}
                    treeNodeFilterProp="path"
                    placeholder={t("familyReportCategories.searchCategories")}
                    onChange={setSelected}
                    value={selected}
                />
            </Form.Item>
            <div className="family-category-picker-actions">
                <Checkbox checked={includeDescendants} onChange={(event) => setIncludeDescendants(event.target.checked)}>
                    {t("familyReportCategories.includeDescendants")}
                </Checkbox>
                <InExButton size="sm" disabled={selected.length === 0} onClick={add}>
                    {t("familyReportCategories.addSelected")}
                </InExButton>
            </div>
        </div>
    );
}

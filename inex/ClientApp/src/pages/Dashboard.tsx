import * as React from "react";
import VisualDashboard from "./Dashboard/VisualDashboard";
import { useDashboardData } from "./Dashboard/useDashboardData";
import { useAppSelector } from "../store/hooks";
import FamilyDashboard from "./Dashboard/FamilyDashboard";

const PersonalDashboard = () => {
    const data = useDashboardData();
    return <VisualDashboard data={data} />;
};

const Dashboard = () => {
    const familySelected = useAppSelector((state) => state.linkedAccount.dashboardFamilySelected
        && state.linkedAccount.linkState?.state === "master"
        && state.linkedAccount.linkState.linkedAccounts.length > 0);
    return familySelected ? <FamilyDashboard /> : <PersonalDashboard />;
};

export default Dashboard;

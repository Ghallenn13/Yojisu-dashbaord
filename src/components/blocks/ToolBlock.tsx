"use client";
import type { Block } from "@/lib/blocks";
import InvoiceDrop from "../modules/InvoiceDrop";
import SupplierCompare from "../modules/SupplierCompare";
import Inventory from "../modules/Inventory";
import CalendarTool from "../modules/CalendarTool";
import ChefTool from "../modules/ChefTool";
import RecipesTool from "../modules/RecipesTool";
import ContractsTool from "../modules/ContractsTool";
import LabelsTool from "../modules/LabelsTool";
import StudioTool from "../modules/StudioTool";
import VeilleTool from "../modules/VeilleTool";
import SettingsTool from "../modules/SettingsTool";
import AccountingExport from "../modules/AccountingExport";
import TicketsTool from "../modules/TicketsTool";

export default function ToolBlock({ block }: { block: Block }) {
  switch (block.type) {
    case "invoice-drop": return <InvoiceDrop />;
    case "supplier-compare": return <SupplierCompare />;
    case "inventory": return <Inventory />;
    case "calendar": return <CalendarTool />;
    case "chef": return <ChefTool />;
    case "recipes": return <RecipesTool />;
    case "contracts": return <ContractsTool />;
    case "labels": return <LabelsTool />;
    case "studio": return <StudioTool />;
    case "veille": return <VeilleTool />;
    case "settings": return <SettingsTool />;
    case "accounting": return <AccountingExport />;
    case "tickets": return <TicketsTool />;
    default: return <div className="text-xs text-muted">Bloc inconnu</div>;
  }
}

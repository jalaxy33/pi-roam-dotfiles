import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	CheckRow,
	ErrorLine,
	PickRow,
	PublicIcon,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { WEB_TOOLS, type WebTool, WebTools } from "./contract.ts";
import { messages } from "./messages.ts";
import { ProviderSettings } from "./own.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	switchesPage(self, WebTools, {
		title: messages.message("title"),
		icon: PublicIcon,
		makeRow: CheckRow,
		note: messages.message("note"),
		hiddenLine: messages.message("hidden"),
		switches: WEB_TOOLS,
		labels: {
			search: { label: messages.message("search") },
			fetch: { label: messages.message("fetch") },
		},
		more: ProviderChoices,
	});
});

const READ = ["selected", "providers", "globalTools"] as const;

function ProviderChoices({ thing, readOnly }: ThingSettingsProps) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const hold = useHeld(ProviderSettings, {}, READ);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready") return null;
	const { selected, providers, globalTools } = hold.held.data;
	const edit = !readOnly && thing === globalTools ? hold.held.can.edit : undefined;
	const rows = providers.map(({ id, name, tools, availability }) => ({
		value: id,
		label: typeof name === "string" ? name : text(name),
		tools,
		availability,
	}));
	return (
		<>
			<RowHeading>{t("providers")}</RowHeading>
			<RowNote>{t("disclosure")}</RowNote>
			<RowList>
				{WEB_TOOLS.map((tool) => (
					<ProviderRow
						key={tool}
						tool={tool}
						edit={edit}
						value={selected[tool]}
						placeholder={t("unavailable", rows.find((row) => row.value === selected[tool])?.label ?? selected[tool])}
						options={rows.filter((row) => row.tools.includes(tool) && row.availability === "ready")}
					/>
				))}
			</RowList>
			{rows.map(({ value, label, availability }) =>
				availability === "ready" ? null : (
					<RowNote key={value}>
						{availability === "unavailable" ? t("unavailable", label) : t("missingKey", label, availability.missingKey)}
					</RowNote>
				),
			)}
		</>
	);
}

type ProviderRowProps = {
	tool: WebTool;
	value: string;
	placeholder: string;
	options: { value: string; label: string }[];
	edit?: Access<typeof ProviderSettings, "edit">;
};

function ProviderRow({ tool, value, placeholder, options, edit }: ProviderRowProps) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	return (
		<>
			<PickRow
				data={{ "data-web-provider": tool }}
				label={t(tool === "search" ? "searchProvider" : "fetchProvider")}
				options={options}
				value={value}
				placeholder={placeholder}
				onPick={
					edit && !action.pending && options.some((option) => option.value !== value)
						? (id) => void action.run((ctx) => edit.select({ tool, id }, ctx))
						: undefined
				}
			/>
			{action.error && <li><ErrorLine text={action.error} /></li>}
		</>
	);
}

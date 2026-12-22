import { Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, type InputOf, Translations } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import {
	BuildIcon,
	ErrorLine,
	InputRow,
	type MakeProps,
	RefreshIcon,
	RowList,
	RowNote,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMakeState,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import {
	ModelsRefreshedRow,
	ModelsRow,
	PromptCacheSettings,
} from "@earendil-works/pi-roam/v1/web/providers";
import { type ComponentType, useState } from "react";
import { CliproxyProvider } from "./contract.ts";
import { messages } from "./messages.ts";

const STATUS_READ = ["info"] as const;
const SETTINGS_READ = ["info", "models", "modelsRefreshedAt", "promptCache"] as const;

export default defineFacet((_host, self) => {
	const flow = flowOf(CliproxyProvider);
	thingPage(self, CliproxyProvider, {
		title: messages.message("providerTitle"),
		icon: BuildIcon,
		views: [],
		configuration: true,
		make: { component: makeForm(flow) },
		status: { component: Status, read: STATUS_READ },
		settings: { component: Settings, read: SETTINGS_READ },
	});
	self.contribute(Translations, messages.translations);
});

function makeForm(flow: ReturnType<typeof flowOf>): ComponentType<MakeProps<InputOf<typeof CliproxyProvider>>> {
	return function Make({ onState, blocked }) {
		const { t } = useMessages(messages);
		const [address, setAddress] = useState("http://127.0.0.1:8317");
		const [done, setDone] = useState<import("@earendil-works/pi-roam/v1/auth").AttemptId | undefined>(undefined);
		const host = hostOf(address.trim());
		useMakeState(
			onState,
			() => {
				if (host === undefined) return { kind: "missing" as const, line: t("addressInvalid") };
				if (done === undefined) return { kind: "missing" as const, line: t("finishSignIn") };
				return {
					kind: "ready" as const,
					input: { baseUrl: address.trim(), attempt: done },
					name: host,
				};
			},
			[address, done, host, t],
		);
		return (
			<div data-cliproxyapi-make={blocked ? "blocked" : ""} inert={blocked}>
				<RowList>
					<InputRow
						label={t("address")}
						onChange={setAddress}
						placeholder={t("addressHint")}
						value={address}
					/>
				</RowList>
				<RowNote>{t("keyHint")}</RowNote>
				<SignInForm
					flow={flow}
					name="CLIProxyAPI"
					onDone={setDone}
					onUndone={() => setDone(undefined)}
					press="choices"
				/>
			</div>
		);
	};
}

function hostOf(address: string): string | undefined {
	try {
		const url = new URL(/^https?:\/\//i.test(address) ? address : `http://${address}`);
		if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
		return url.host || undefined;
	} catch {
		return undefined;
	}
}

function Status({ held }: ThingSettingsProps<typeof CliproxyProvider, typeof STATUS_READ>) {
	const { t } = useMessages(messages);
	const status = held.data.info.status;
	return <Text data-cliproxyapi-status={status}>{t(status === "signedIn" ? "signedIn" : "signInNeeded")}</Text>;
}

function Settings({ thing, held, readOnly }: ThingSettingsProps<typeof CliproxyProvider, typeof SETTINGS_READ>) {
	const { info, models, modelsRefreshedAt: refreshed, promptCache } = held.data;
	const flow = flowOf(CliproxyProvider);
	const refresh = readOnly ? undefined : held.can.manage?.refreshModels;
	const refreshing = useAction(held.can.manage);
	const again = readOnly ? undefined : held.can.manage?.signInAgain;
	const signingIn = useAction(held.can.manage);
	return (
		<Stack align="stretch" gap="small">
			<RowList>
				<ModelsRow models={models.rows} providerName={info.providerName} />
				<ModelsRefreshedRow
					refresh={
						refresh === undefined
							? undefined
							: { run: () => void refreshing.run((ctx) => refresh({}, ctx)), pending: refreshing.pending }
					}
					refreshedAt={refreshed}
				/>
			</RowList>
			<ErrorLine text={refreshing.error} />
			{again === undefined ? null : (
				<Stack align="stretch" gap="xSmall">
					<SignInForm
						flow={flow}
						Icon={RefreshIcon}
						label="Sign in again"
						name="CLIProxyAPI"
						onDone={(attempt) => void signingIn.run((ctx) => again({ attempt }, ctx))}
						press="row"
					/>
					<ErrorLine text={signingIn.error} />
				</Stack>
			)}
			<PromptCacheSettings
				promptCache={promptCache}
				provider={thing}
				set={readOnly ? undefined : held.can.manage?.setPromptCache}
			/>
		</Stack>
	);
}

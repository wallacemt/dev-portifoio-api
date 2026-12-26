//biome-ignore-all lint/suspicious/noConsole: programa de linha de comando
/** Sincronização automática no Windows: uma tarefa do Agendador que roda o agente de hora em hora, sem janela. */
import { execFileSync } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const TASK = "RadioAgente";
const SCRIPT = join(homedir(), ".radio-agente.cmd");
export const LOG = join(homedir(), ".radio-agente.log");

/** Aspas e `%` têm outro sentido em um .cmd. */
const quote = (text: string) => `"${text.split("%").join("%%")}"`;

export function scriptFor(program: string[], folder: string, log = LOG): string {
  return `@echo off\r\nchcp 65001 >nul\r\n${[...program, folder].map(quote).join(" ")} --enviar > ${quote(log)} 2>&1\r\n`;
}

export async function schedule(folder: string, entry: string) {
  if (process.platform !== "win32") throw new Error("O agendamento automático só existe no Windows.");
  // Rodando pelo bun, é preciso dizer qual arquivo; o programa compilado já é o próprio executável.
  const program = basename(process.execPath).toLowerCase().startsWith("bun") ? [process.execPath, entry] : [process.execPath];
  await writeFile(SCRIPT, scriptFor(program, folder));
  execFileSync("schtasks", ["/create", "/f", "/tn", TASK, "/sc", "hourly", "/tr", `conhost.exe --headless "${SCRIPT}"`], { stdio: "ignore" });
  console.log(`Pronto: a pasta será sincronizada de hora em hora. O resultado da última vez fica em ${LOG}`);
}

export async function unschedule() {
  if (process.platform !== "win32") throw new Error("O agendamento automático só existe no Windows.");
  execFileSync("schtasks", ["/delete", "/f", "/tn", TASK], { stdio: "ignore" });
  await rm(SCRIPT, { force: true });
  console.log("Sincronização automática desligada.");
}

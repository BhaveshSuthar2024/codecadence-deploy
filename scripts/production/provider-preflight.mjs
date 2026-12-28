// Server-side SSM preflight only; lifecycle startup/shutdown remains operator-controlled.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function assertProviderCaller(caller, env = {}) {
  const role = env.PROVIDER_EXPECTED_ROLE ?? "CodeCadenceJudge0Tunnel";
  if (!["CodeCadenceJudge0Tunnel", "CodeCadenceExecutionTunnel"].includes(role))
    throw Error("PROVIDER_CALLER_IDENTITY_MISMATCH");
  if (
    caller.Account !== "068091562483" ||
    !new RegExp(
      "^arn:aws:sts::068091562483:assumed-role/" +
        role +
        "/" +
        (role === "CodeCadenceExecutionTunnel"
          ? "codecadence-execution-tunnel$"
          : ".+"),
    ).test(caller.Arn ?? "")
  )
    throw Error("PROVIDER_CALLER_IDENTITY_MISMATCH");
}
export function assertProviderResources(env, caller, instance) {
  const required = [
    "PROVIDER_EXPECTED_AMI",
    "PROVIDER_EXPECTED_SUBNET",
    "PROVIDER_EXPECTED_VPC",
    "PROVIDER_EXPECTED_ENI",
    "PROVIDER_EXPECTED_SECURITY_GROUPS",
  ];
  if (
    env.PROVIDER_TUNNEL_APPROVAL !== "APPROVED_SERVER_SIDE_TUNNEL" ||
    required.some((k) => !env[k] || env[k].includes("REPLACE"))
  )
    throw Error("PROVIDER_RESOURCE_PINS_REQUIRED");
  assertProviderCaller(caller, env);
  if (
    instance.InstanceId !== "i-0cb8b2e5473dcdb23" ||
    instance.State?.Name !== "running" ||
    instance.ImageId !== env.PROVIDER_EXPECTED_AMI ||
    instance.SubnetId !== env.PROVIDER_EXPECTED_SUBNET ||
    instance.VpcId !== env.PROVIDER_EXPECTED_VPC ||
    !instance.NetworkInterfaces?.some(
      (n) =>
        n.Attachment?.DeviceIndex === 0 &&
        n.NetworkInterfaceId === env.PROVIDER_EXPECTED_ENI,
    ) ||
    !instance.BlockDeviceMappings?.some(
      (d) => d.Ebs?.VolumeId === "vol-0d6abf0e66f1375f3",
    ) ||
    instance.SecurityGroups.map((g) => g.GroupId)
      .sort()
      .join(",") !==
      env.PROVIDER_EXPECTED_SECURITY_GROUPS.split(",").sort().join(",")
  )
    throw Error("PROVIDER_RESOURCE_IDENTITY_MISMATCH");
}
export function preflightProvider(env, run) {
  if (env.PROVIDER_TUNNEL_APPROVAL !== "APPROVED_SERVER_SIDE_TUNNEL")
    throw Error("PROVIDER_TUNNEL_NOT_APPROVED");
  const aws = (args) =>
    run([
      "--profile",
      "codecadence",
      "--region",
      "ap-south-1",
      ...args,
      "--output",
      "json",
      "--no-cli-pager",
    ]);
  const caller = aws(["sts", "get-caller-identity"]);
  assertProviderCaller(caller, env);
  const data = aws([
    "ec2",
    "describe-instances",
    "--instance-ids",
    "i-0cb8b2e5473dcdb23",
  ]);
  if (
    data.Reservations?.length !== 1 ||
    data.Reservations[0].Instances?.length !== 1
  )
    throw Error("PROVIDER_RESOURCE_AMBIGUOUS");
  assertProviderResources(env, caller, data.Reservations[0].Instances[0]);
  return {
    accountVerified: true,
    resourceVerified: true,
    instanceRunning: true,
    startedInstance: false,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.platform !== "linux") throw Error("SERVER_LINUX_REQUIRED");
    console.log(
      JSON.stringify(
        preflightProvider(process.env, (args) =>
          JSON.parse(
            execFileSync("aws", args, {
              encoding: "utf8",
              timeout: 15000,
              stdio: ["ignore", "pipe", "pipe"],
            }),
          ),
        ),
      ),
    );
  } catch {
    console.error(
      "Provider identity preflight rejected; no instance startup attempted. Private diagnostics withheld.",
    );
    process.exitCode = 1;
  }
}

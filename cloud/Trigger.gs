// Only after the separately approved trigger-stage manifest is installed.
function authorizeTriggerAccess() {
  ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, [
    "https://www.googleapis.com/auth/script.scriptapp",
  ]);
}
function installThreeHourTrigger() {
  return locked_((p) => {
    destinations_(p);
    if (!p.getProperty("lastComplete"))
      throw Error("Run collectSignalFlow and inspect logs first");
    if (
      ScriptApp.getProjectTriggers().some(
        (t) => t.getHandlerFunction() === "collectSignalFlow",
      )
    )
      return;
    ScriptApp.newTrigger("collectSignalFlow")
      .timeBased()
      .everyHours(3)
      .create();
  });
}

<!-- host-capability: skill-publishing -->

# Skill sharing

Publish only the installed skills the user named through Orca. The owner
sets the separate default-off permission in Settings > Share Skills.
Manual reviewed publication stays available to the user. Agent
publication needs an authorized installed-skill inventory and publishing
tool on the local host with the exact signed-in Orca profile.

Use a discovered ID or an unambiguous skill name. Multiple selections
create one named bundle and one unlisted link. Inspect what is being
shared because skill folders can contain configuration, scripts and
credentials. Report the returned link and IDs, keeping authentication
material private. Using a bundle name owned by the current account can
add a new version. On a name collision with another owner, ask for a
different name.

A disabled permission, forwarded invocation, paired/SSH runtime or a
headless host can prevent publication. Report that refusal and avoid
retries without a resolved cause. If the host is already staging an
agent bundle, wait for that publication to finish before retrying.

<!-- /host-capability -->

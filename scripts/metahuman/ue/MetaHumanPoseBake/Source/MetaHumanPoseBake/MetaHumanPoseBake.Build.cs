using UnrealBuildTool;

public class MetaHumanPoseBake : ModuleRules
{
    public MetaHumanPoseBake(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
        PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine" });
    }
}

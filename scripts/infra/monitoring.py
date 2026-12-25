import json


def template():
    resources = {}
    topic = {"Ref": "TopicArn"}
    enabled = {"Fn::If": ["Notify", True, False]}
    instance = {"InstanceId": {"Ref": "InstanceId"}}
    root = {
        **instance,
        "path": "/",
        "device": {"Ref": "RootDevice"},
        "fstype": {"Ref": "RootFilesystem"},
        "ImageId": {"Ref": "ImageId"},
        "InstanceType": {"Ref": "InstanceType"},
    }

    def alarm(name, namespace, dimensions, metric, threshold, required, periods,
              *, statistic="Average", period=60, below=False, heartbeat=False):
        resources[name] = {
            "Type": "AWS::CloudWatch::Alarm",
            "Properties": {
                "AlarmName": {"Fn::Sub": "${AWS::StackName}-" + name},
                "ActionsEnabled": enabled,
                "AlarmActions": [topic],
                "OKActions": [topic],
                "Namespace": namespace,
                "MetricName": metric,
                "Dimensions": [{"Name": k, "Value": v} for k, v in dimensions.items()],
                "Statistic": statistic,
                "Period": period,
                "Threshold": threshold,
                "ComparisonOperator": "LessThanThreshold" if below else "GreaterThanThreshold",
                "EvaluationPeriods": periods,
                "DatapointsToAlarm": required,
                "TreatMissingData": "breaching" if heartbeat else "missing",
            },
        }

    def heartbeat(name, namespace, dimensions, metric):
        alarm(name, namespace, dimensions, metric, 1, 5, 5,
              statistic="SampleCount", below=True, heartbeat=True)

    alarm("HostCpu", "AWS/EC2", instance, "CPUUtilization", 85, 2, 3, period=300)
    alarm("HostStatus", "AWS/EC2", instance, "StatusCheckFailed", 0, 2, 2, statistic="Maximum")
    alarm("HostMemory", "CWAgent", instance, "mem_used_percent", 85, 3, 5)
    alarm("HostMemoryCritical", "CWAgent", instance, "mem_used_percent", 90, 2, 5)
    alarm("RootDisk", "CWAgent", root, "disk_used_percent", 85, 5, 10)
    heartbeat("AgentMissing", "CWAgent", instance, "mem_used_percent")

    for role in ("Primary", "Replica"):
        db = {"DBInstanceIdentifier": {"Ref": role}}
        alarm(role + "Memory", "AWS/RDS", db, "FreeableMemory", 80 * 2**20, 3, 5,
              below=True, statistic="Minimum")
        alarm(role + "Storage", "AWS/RDS", db, "FreeStorageSpace", 3584 * 2**20, 5, 5,
              below=True, statistic="Minimum")
        heartbeat(role + "Missing", "AWS/RDS", db, "FreeableMemory")
        if role == "Primary":
            alarm("PrimaryCpu", "AWS/RDS", db, "CPUUtilization", 30, 20, 30)
            alarm("PrimaryCpuCritical", "AWS/RDS", db, "CPUUtilization", 70, 3, 5)
            alarm("PrimarySwap", "AWS/RDS", db, "SwapUsage", 300 * 2**20, 5, 10)
            alarm("PrimaryConnections", "AWS/RDS", db, "DatabaseConnections", 60, 3, 5)
            alarm("PrimaryWriteLatency", "AWS/RDS", db, "WriteLatency", 0.025, 3, 5)
        else:
            alarm("ReplicaCpu", "AWS/RDS", db, "CPUUtilization", 50, 5, 10)
            alarm("ReplicaLag", "AWS/RDS", db, "ReplicaLag", 60, 3, 5)
            alarm("ReplicaLagCritical", "AWS/RDS", db, "ReplicaLag", 120, 2, 3)

    resources["DatabaseEvents"] = {
        "Type": "AWS::RDS::EventSubscription",
        "Condition": "Notify",
        "Properties": {
            "SnsTopicArn": topic,
            "SourceType": "db-instance",
            "SourceIds": [{"Ref": "Primary"}, {"Ref": "Replica"}],
            "EventCategories": ["failover", "failure", "low storage", "availability"],
            "Enabled": True,
        },
    }
    parameters = {
        name: {"Type": "String", "MinLength": 1}
        for name in ("InstanceId", "ImageId", "InstanceType", "RootDevice",
                     "RootFilesystem", "Primary", "Replica", "TopicArn")
    }
    parameters["Notifications"] = {
        "Type": "String", "Default": "off", "AllowedValues": ["off", "on"]
    }
    return {
        "Parameters": parameters,
        "Conditions": {"Notify": {"Fn::Equals": [{"Ref": "Notifications"}, "on"]}},
        "Resources": resources,
    }


if __name__ == "__main__":
    print(json.dumps(template(), indent=2))
